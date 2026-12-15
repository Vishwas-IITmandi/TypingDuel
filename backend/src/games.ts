import { randomBytes } from "node:crypto";
import { prisma } from "./db.js";
import { Prisma, type Game, type Outcome } from "./generated/prisma/client.js";
import { lockRoom } from "./rooms.js";

export type Versions = Pick<Game, "wordListVersion" | "scoringVersion">;
type Preset = Pick<Game, "mode" | "target">;
export function passage({ wordListVersion, scoringVersion }: Versions) {
  return { wordListVersion, scoringVersion, seed: BigInt(randomBytes(4).readUInt32BE()) };
}

type Score = {
  elapsedMs: number;
  netWpm: number;
  rawWpm: number;
  consistency: number;
  attempts: number;
  mistakes: number;
  correct: number;
  incorrect: number;
  extra: number;
  missed: number;
};

function metrics(score: Score) {
  const { elapsedMs, netWpm, rawWpm, consistency, attempts, mistakes, correct, incorrect, extra, missed } = score;
  const accuracy = attempts ? new Prisma.Decimal(attempts - mistakes).times(100).div(attempts) : new Prisma.Decimal(0);
  return { elapsedMs, netWpm, rawWpm, accuracy, consistency, attempts, mistakes, correct, incorrect, extra, missed };
}

type Solo = Versions & Preset & Pick<Game, "id" | "isRetry" | "seed">;

export function saveSolo(userId: string, run: Solo, score: Score) {
  const finishedAt = new Date();
  const startedAt = new Date(+finishedAt - score.elapsedMs);
  const { id, mode, target, seed, wordListVersion, scoringVersion, isRetry } = run;
  // A nested write is atomic. A replay of this ID fails without changing its score.
  return prisma.game.create({ data: {
    id, mode, target, seed, wordListVersion, scoringVersion, isRetry,
    category: "SOLO", phase: "FINISHED", startedAt, finishedAt,
    results: { create: { ...metrics(score), userId, completion: "COMPLETED", verification: "LOCAL", recordedAt: finishedAt } },
  } });
}

export function createRound(roomId: string, hostId: string, preset: Preset, versions: Versions,
  canStart?: (players: string[]) => boolean) {
  return prisma.$transaction(async tx => {
    const room = await lockRoom(tx, roomId);
    if (room.hostId !== hostId || room.games.length) throw new Error("Cannot create round");
    if (canStart && (room.members.length < 2 || room.members.some(m => m.reservedUntil) ||
      !canStart(room.members.map(m => m.userId)))) throw new Error("Lobby changed");
    const last = await tx.game.findFirst({ where: { roomId }, orderBy: { roundNumber: "desc" } });
    let settings = passage(versions);
    while (settings.seed === last?.seed) settings = passage(versions);
    const waiting = await tx.game.create({ data: {
      roomId, roundNumber: (last?.roundNumber ?? 0) + 1, category: "ROOM",
      mode: preset.mode, target: preset.target, ...settings,
    } });
    if (!canStart) return waiting;
    return tx.game.update({ where: { id: waiting.id, phase: "WAITING" }, data: { phase: "COUNTDOWN" } });
  });
}

export function countdown(id: string) {
  return prisma.$transaction(async tx => {
    const { roomId } = await tx.game.findUniqueOrThrow({ where: { id } });
    if (roomId) {
      const room = await lockRoom(tx, roomId);
      if (room.members.filter(m => !m.reservedUntil).length < 2) throw new Error("Not enough players");
    }
    return tx.game.update({
      where: { id, phase: "WAITING", category: { not: "SOLO" } }, data: { phase: "COUNTDOWN" },
    });
  });
}

// Retained by the authoritative server, never reconstructed from the end-of-round roster.
export async function startGame(id: string, scheduledStart?: Date) {
  return prisma.$transaction(async tx => {
    const game = await tx.game.findUniqueOrThrow({ where: { id }, include: { invite: true } });
    let players: string[];
    if (game.roomId) {
      const room = await lockRoom(tx, game.roomId);
      if (room.members.some(m => m.reservedUntil)) throw new Error("Disconnected player");
      players = room.members.map(m => m.userId);
    } else if (game.invite) {
      players = [game.invite.senderId, game.invite.recipientId];
    } else {
      throw new Error("Missing participants");
    }
    if (players.length < 2 || players.length > 6) throw new Error("Invalid player count");
    const startedAt = scheduledStart ?? new Date();
    if (+startedAt > Date.now()) throw new Error("Countdown still running");
    const deadlineAt = new Date(+startedAt + (game.mode === "WORDS" ? 180 : game.target) * 1000);
    const active = await tx.game.update({
      where: { id, phase: "COUNTDOWN" }, data: { phase: "ACTIVE", startedAt, deadlineAt },
    });
    return { game: active, players: Object.freeze(players) };
  });
}

type Match = Awaited<ReturnType<typeof startGame>>;
export type Performance = { userId: string } & (
  { completion: "COMPLETED"; score: Score } | { completion: "DNF" | "FORFEIT" | "ENDED_EARLY" }
);

type OfficialScore = ReturnType<typeof metrics>;

function compareScores(mode: Game["mode"], a: OfficialScore, b: OfficialScore) {
  const difference = mode === "TIME" ? b.netWpm - a.netWpm : a.elapsedMs - b.elapsedMs;
  return difference || b.accuracy.comparedTo(a.accuracy);
}

// Called only with the server's final performances. Compare official numbers
// before PostgreSQL reduces them to six decimal places.
export function finishGame(match: Match, results: Performance[], finishedAt = new Date()) {
  const { players, game } = match;
  const duel = game.category === "DUEL";
  const ids = new Set(results.map(r => r.userId));
  if (ids.size !== results.length || players.length !== results.length || players.some(id => !ids.has(id))
      || (duel ? results.length !== 2 : results.length < 2 || results.length > 6)) {
    throw new Error("Invalid participants");
  }
  const forfeits = results.filter(r => r.completion === "FORFEIT").length;
  if (forfeits > 1 || (!duel && forfeits) || results.some(r =>
    (r.completion === "ENDED_EARLY" && !forfeits) || (r.completion === "DNF" && forfeits))) {
    throw new Error("Invalid completion");
  }
  const rows = results.map(r => ({
    userId: r.userId, completion: r.completion, recordedAt: finishedAt,
    verification: "SERVER_VERIFIED" as const,
    score: r.completion === "COMPLETED" ? metrics(r.score) : null,
  }));
  const completed = rows.flatMap(r => r.score ?? []).sort((a, b) => compareScores(game.mode, a, b));
  const data = rows.map(({ score, ...row }) => {
    const rank = score ? 1 + completed.findIndex(other => compareScores(game.mode, score, other) === 0) : null;
    let outcome: Outcome | null = null;
    if (duel && forfeits) {
      outcome = row.completion === "FORFEIT" ? "LOSS" : "WIN";
    } else if (duel && completed.length) {
      const draw = completed.length === 2 && compareScores(game.mode, completed[0], completed[1]) === 0;
      outcome = draw ? "DRAW" : rank === 1 ? "WIN" : "LOSS";
    }
    return { ...row, ...score, outcome, placement: duel ? null : rank };
  });
  return prisma.game.update({
    where: { id: game.id, category: game.category, phase: "ACTIVE" },
    data: { phase: "FINISHED", finishedAt, results: { createMany: { data } } },
    include: { results: true },
  });
}
