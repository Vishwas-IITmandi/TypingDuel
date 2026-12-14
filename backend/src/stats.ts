import { prisma } from "./db.js";
import { Prisma, type Game, type GameCategory, type GameResult } from "./generated/prisma/client.js";
import { pair } from "./social.js";

type Preset = Pick<Game, "mode" | "target">;
type Scope = { category: GameCategory; preset?: Preset };
type HistoryOptions = Scope & {
  sort?: "recordedAt" | "netWpm" | "accuracy";
  direction?: "asc" | "desc";
};

function eligible(userId: string, { category, preset }: Scope): Prisma.GameResultWhereInput {
  return {
    userId, game: { phase: "FINISHED", category, mode: preset?.mode, target: preset?.target },
    verification: category === "SOLO" ? undefined : "SERVER_VERIFIED",
  };
}

// The future API must supply its authenticated viewer, never a profile parameter.
export function myHistory(viewerId: string, options: HistoryOptions) {
  const { sort = "recordedAt", direction = "desc" } = options;
  const order: Prisma.GameResultOrderByWithRelationInput = sort === "recordedAt"
    ? { recordedAt: direction }
    : { [sort]: { sort: direction, nulls: "last" } };
  return prisma.gameResult.findMany({
    where: eligible(viewerId, options),
    include: { game: true },
    orderBy: [order, { gameId: "asc" }],
  });
}

export function sharedResults(viewerId: string, gameId: string) {
  return prisma.gameResult.findMany({
    where: { gameId, game: { phase: "FINISHED", results: { some: { userId: viewerId } } } },
    select: {
      userId: true, netWpm: true, accuracy: true, elapsedMs: true, completion: true,
      placement: true, outcome: true, verification: true,
    },
  });
}

type PersonalBest = Preset & Pick<Game, "category"> &
  Pick<GameResult, "gameId" | "recordedAt" | "verification"> &
  { netWpm: Prisma.Decimal; accuracy: Prisma.Decimal };

export function personalBests(userId: string, category?: GameCategory, preset?: Preset) {
  // PostgreSQL picks one winner per played preset without loading the player's history.
  return prisma.$queryRaw<PersonalBest[]>`
    SELECT DISTINCT ON (g.category, g.mode, g.target)
      g.category, g.mode, g.target, r."gameId", r."recordedAt", r.verification, r."netWpm", r.accuracy
    FROM "GameResult" r JOIN "Game" g ON g.id = r."gameId"
    WHERE r."userId" = ${userId}::uuid AND g.phase = 'FINISHED' AND NOT g."isRetry"
      AND r.completion = 'COMPLETED' AND (g.category = 'SOLO' OR r.verification = 'SERVER_VERIFIED')
      ${category ? Prisma.sql`AND g.category = ${category}::"GameCategory"` : Prisma.empty}
      ${preset ? Prisma.sql`AND g.mode = ${preset.mode}::"GameMode" AND g.target = ${preset.target}` : Prisma.empty}
    ORDER BY g.category, g.mode, g.target, r."netWpm" DESC, r.accuracy DESC, r."recordedAt", r."gameId"`;
}

async function outcomes(where: Prisma.GameResultWhereInput) {
  const groups = await prisma.gameResult.groupBy({ by: ["outcome"], where, _count: true });
  const counts = new Map(groups.map(row => [row.outcome, row._count]));
  return { wins: counts.get("WIN") ?? 0, losses: counts.get("LOSS") ?? 0, draws: counts.get("DRAW") ?? 0 };
}

export function headToHead(userId: string, opponentId: string) {
  if (userId === opponentId) throw new Error("Distinct players required");
  return outcomes({
    userId, verification: "SERVER_VERIFIED",
    game: { phase: "FINISHED", category: "DUEL", results: { some: { userId: opponentId, verification: "SERVER_VERIFIED" } } },
  });
}

export async function summary(userId: string, scope: Scope) {
  const where = eligible(userId, scope);
  const completed = await prisma.gameResult.aggregate({
    where: { ...where, completion: "COMPLETED" },
    _avg: { netWpm: true, accuracy: true }, _count: true,
  });
  const averages = {
    completed: completed._count, averageWpm: completed._avg.netWpm, averageAccuracy: completed._avg.accuracy,
  };
  if (scope.category === "SOLO") return { ...averages, plays: completed._count };
  const plays = await prisma.gameResult.count({ where });
  if (scope.category === "DUEL") return { ...averages, plays, ...await outcomes(where) };
  const wins = await prisma.gameResult.count({ where: { ...where, completion: "COMPLETED", placement: 1 } });
  const dnf = await prisma.gameResult.count({ where: { ...where, completion: "DNF" } });
  return { ...averages, plays, wins, dnf };
}

export async function profile(viewerId: string, userId: string) {
  const identity = await prisma.user.findUniqueOrThrow({
    where: { id: userId }, select: { tag: true, displayName: true, avatarRef: true },
  });
  const owner = viewerId === userId;
  if (!owner) {
    const friendship = await prisma.friendship.findUnique({
      where: { lowUserId_highUserId: pair(viewerId, userId) },
    });
    if (friendship?.status !== "ACCEPTED") return identity;
  }
  return {
    ...identity, bests: await personalBests(userId),
    solo: await summary(userId, { category: "SOLO" }),
    duel: await summary(userId, { category: "DUEL" }),
    room: await summary(userId, { category: "ROOM" }),
    ...(owner ? {} : { headToHead: await headToHead(viewerId, userId) }),
  };
}
