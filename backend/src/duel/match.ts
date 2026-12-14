import { prisma } from "../db.js";
import { countdown, finishGame, startGame } from "../games.js";
import type { Game, GameResult } from "../generated/prisma/client.js";
import { passage } from "./passage.js";
import { Racer } from "./score.js";
import type { Peer } from "./socket.js";
import { parsePreset, type Action, type GameView, type Preset } from "./wire.js";

export const versions = { wordListVersion: "english-v1", scoringVersion: "duel-v1" };

// Only unscored games from this single-process engine can be abandoned.
// No partial keystroke history exists from which to reconstruct a fair result.
export function abandon(id?: string) {
  return prisma.$transaction(async tx => {
    const games = await tx.game.findMany({
      where: { id, category: "DUEL", ...versions, phase: { not: "FINISHED" }, results: { none: {} } },
      select: { id: true },
    });
    const ids = { in: games.map(game => game.id) };
    await tx.gameInvite.updateMany({
      where: { acceptedGameId: ids },
      data: { acceptedGameId: null, status: "CANCELLED", respondedAt: new Date() },
    });
    await tx.game.deleteMany({ where: { id: ids, phase: { not: "FINISHED" }, results: { none: {} } } });
  });
}

export async function report(peer: Peer, id: string) {
  const game = await prisma.game.findFirst({
    where: { id, phase: "FINISHED", category: "DUEL", results: { some: { userId: peer.id } } },
    include: { results: { include: { user: { select: { tag: true } } } } },
  });
  if (!game) return peer.send({ type: "cancelled", id });
  sendResult(peer, game);
}

function sendResult(peer: Peer, game: Game & { results: (GameResult & { user: { tag: string } })[] }) {
  const scores = game.results.map(row => ({
    tag: row.user.tag, elapsed: row.elapsedMs, completion: row.completion, outcome: row.outcome,
    wpm: row.netWpm?.toNumber() ?? null, accuracy: row.accuracy?.toNumber() ?? null,
  }));
  const first = game.results[0].userId === peer.id ? 0 : 1;
  peer.send({ type: "result", id: game.id, preset: parsePreset({ mode: game.mode, target: game.target }),
    me: scores[first], rival: scores[1 - first], duration: +game.finishedAt! - +game.startedAt! });
}

type Round = Awaited<ReturnType<typeof startGame>>;
type Input = Action | { type: "join" | "drop" | "tick" };

export class Match {
  readonly id: string;
  readonly racers: Racer[];
  private preset: Preset;
  private words: string[];
  private peers: Map<string, Peer>;
  private release: () => void;
  private round?: Round;
  private start: number | null = null;
  private deadline: number | null = null;
  private readyBy = Date.now() + 15000;
  private closed = false;
  private queue = Promise.resolve();
  private timer?: NodeJS.Timeout;

  constructor(game: Game, racers: Racer[], peers: Map<string, Peer>, release: () => void) {
    this.id = game.id;
    this.racers = racers;
    this.peers = peers;
    this.release = release;
    this.preset = parsePreset({ mode: game.mode, target: game.target });
    this.words = passage(Number(game.seed), game.mode === "WORDS" ? game.target : 1500);
    this.broadcast();
    this.schedule();
  }

  private rival(me: Racer) { return this.racers.find(r => r !== me)!; }

  private snapshot(me: Racer) {
    const other = this.rival(me);
    const phase: GameView["phase"] = this.round ? "ACTIVE" : this.start ? "COUNTDOWN" : "WAITING";
    this.peers.get(me.id)?.send({
      type: "game", id: this.id, tag: me.tag, rival: other.tag, preset: this.preset,
      start: this.start, deadline: this.deadline, phase, words: this.words, seq: me.seq,
      typed: me.typed, elapsed: me.elapsed, progress: other.progress,
    });
  }

  private broadcast() { this.racers.forEach(r => this.snapshot(r)); }

  private schedule() {
    clearTimeout(this.timer);
    if (this.closed) return;
    const next = this.round ? Math.min(this.deadline!, ...this.racers.map(r => r.grace))
      : this.start ?? this.readyBy;
    this.timer = setTimeout(() => this.run("", { type: "tick" }), Math.max(1, next - Date.now())).unref();
  }

  // Sequence timer callbacks with both sockets, retaining server arrival time
  // so a slow database write cannot extend a round or reorder the last keys.
  run(actor: string, input: Input, now = Date.now()) {
    this.queue = this.queue.then(async () => {
      if (this.closed) return;
      await this.step(actor, input, now);
      this.schedule();
    }).catch(() => {
      console.error("Duel interrupted");
      if (this.closed) return;
      return this.end().catch(() => {
        this.timer = setTimeout(() => this.run("", { type: "tick" }), 1000).unref();
      });
    });
    return this.queue;
  }

  private async step(actor: string, input: Input, now: number) {
    if (!this.round && this.start !== null && now >= this.start) {
      this.round = await startGame(this.id, new Date(this.start));
      this.deadline = +this.round.game.deadlineAt!;
      this.broadcast();
    }
    if (this.round) {
      const absent = this.racers.filter(r => r.grace <= now).sort((a, b) => a.grace - b.grace)[0];
      if (absent) return this.finish(absent.grace, absent.id);
      if (now >= this.deadline!) {
        if (this.preset.mode === "TIME") this.racers.forEach(r => { r.elapsed = this.preset.target * 1000; });
        return this.finish(this.deadline!);
      }
    } else if (!this.start && now >= this.readyBy) return this.end();

    const me = this.racers.find(r => r.id === actor);
    if (!me) return;
    switch (input.type) {
      case "join":
        me.grace = Infinity;
        this.snapshot(me);
        break;
      case "ready":
        if (this.start) return;
        me.ready = true;
        if (this.racers.every(r => r.ready)) {
          await countdown(this.id);
          this.start = Date.now() + 3000;
          this.broadcast();
        }
        break;
      case "drop":
      case "quit":
        if (!this.round) return this.end();
        if (me.elapsed !== null) return;
        if (input.type === "quit") return this.finish(now, me.id);
        me.grace = Math.min(now + 10000, this.deadline!);
        break;
      case "key": {
        if (!this.round || me.elapsed !== null || now < this.start! || input.seq !== me.seq + 1) {
          return this.snapshot(me);
        }
        me.press(this.words, this.preset.mode === "WORDS", input.key, now - this.start!);
        this.peers.get(this.rival(me).id)?.send({ type: "progress", id: this.id, progress: me.progress });
        if (me.elapsed !== null) this.snapshot(me);
        if (this.racers.every(r => r.elapsed !== null)) await this.finish(now);
      }
    }
  }

  private async finish(now: number, forfeited?: string) {
    const results = this.racers.map(r => r.result(this.words, forfeited));
    const game = await finishGame(this.round!, results, new Date(now));
    await this.end(game);
  }

  private async end(game?: Game & { results: GameResult[] }) {
    if (!game) await abandon(this.id);
    this.closed = true;
    clearTimeout(this.timer);
    this.release();
    const results = game?.results.map(row => ({
      ...row, user: { tag: this.racers.find(r => r.id === row.userId)!.tag },
    }));
    for (const r of this.racers) {
      const peer = this.peers.get(r.id);
      if (!peer) continue;
      if (game && results) sendResult(peer, { ...game, results });
      else peer.send({ type: "cancelled", id: this.id });
    }
  }
}
