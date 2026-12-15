import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { createRound, finishGame, startGame } from "../games.js";
import { graceDeadline, lockRoom, updateRoster } from "../rooms.js";
import { passage } from "./passage.js";
import { Racer } from "./score.js";
import type { Peer } from "./socket.js";
import { parsePreset, type Action, type Preset, type RoomView, type Standings } from "./wire.js";

type Input = Action | { type: "disconnect" | "reconnect" | "tick" };
type Seat = { userId: string; seat: number; reservedUntil: Date | null; user: { tag: string } };
type Race = {
  id: string; start: number; deadline: number; words: string[];
  match?: Awaited<ReturnType<typeof startGame>>;
  racers: Map<string, Racer>;
};
const versions = { wordListVersion: "english-v1", scoringVersion: "room-v1" };

export class Lobby {
  private members: Seat[] = [];
  private host: string | null = null;
  private ready = new Set<string>();
  private revision = randomUUID();
  private preset: Preset = { mode: "TIME", target: 30 };
  private round = 1;
  private race?: Race;
  private results = new Map<string, Standings>();
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private queue = Promise.resolve();

  constructor(readonly id: string, private code: string, private peers: Map<string, Peer>,
    private refresh: () => Promise<void>, private index: (previous: string[], current: string[]) => void) {}

  private reset() {
    this.ready.clear();
    this.revision = randomUUID();
  }

  private async roster() {
    const room = await prisma.room.findUniqueOrThrow({
      where: { id: this.id }, include: { members: {
        orderBy: { seat: "asc" }, include: { user: { select: { tag: true } } },
      } },
    });
    if (this.host !== room.hostId) this.reset();
    this.host = room.hostId;
    this.index(this.members.map(m => m.userId), room.members.map(m => m.userId));
    for (const { userId } of this.members) {
      if (room.members.some(m => m.userId === userId)) continue;
      this.ready.delete(userId);
      this.results.delete(userId);
      this.peers.get(userId)?.send({ type: "room", room: null });
    }
    this.members = room.members;
  }

  private snapshot(userId: string) {
    const peer = this.peers.get(userId);
    const race = this.race;
    const me = race?.racers.get(userId);
    if (!peer || !this.connected(userId) || (race && !me)) return;
    const room: RoomView = {
      id: this.id, tag: peer.tag, code: this.code, revision: this.revision,
      host: this.members.find(m => m.userId === this.host)?.user.tag ?? null,
      round: this.round, preset: this.preset, standings: this.results.get(userId) ?? null,
      members: this.members.map(m => ({
        seat: m.seat, tag: m.user.tag, ready: this.ready.has(m.userId),
        reservedUntil: m.reservedUntil?.getTime() ?? null,
        progress: race?.racers.get(m.userId)?.progress ?? null,
      })),
      race: race && me ? {
        id: race.id, phase: race.match ? "ACTIVE" : "COUNTDOWN", words: race.words,
        start: race.start, deadline: race.deadline, typed: me.typed, seq: me.seq, elapsed: me.elapsed,
      } : null,
    };
    peer.send({ type: "room", room });
  }

  private connected(user: string) {
    return this.members.some(m => m.userId === user && !m.reservedUntil);
  }

  private broadcast() {
    for (const m of this.members) this.snapshot(m.userId);
  }

  private schedule() {
    clearTimeout(this.timer);
    if (this.stopped) return;
    const race = this.race;
    const next = Math.min(race ? race.match ? race.deadline : race.start : Infinity,
      ...this.members.map(m => m.reservedUntil?.getTime() ?? Infinity));
    if (Number.isFinite(next)) {
      this.timer = setTimeout(() => this.run("", { type: "tick" }), Math.max(1, next - Date.now())).unref();
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.queue;
  }

  // One queue per room. Keep socket arrival times even across an awaited write.
  private enqueue(work: () => Promise<void>) {
    const job = this.queue.then(work).finally(() => this.schedule());
    this.queue = job.catch(() => {});
    return job;
  }

  admit(user: string, claim?: () => Promise<unknown>) {
    return this.enqueue(async () => {
      await this.advance(Date.now());
      await claim?.();
      // A browser can close while the seat transaction is pending.
      await this.roster();
      if (!this.peers.has(user)) return this.change("disconnect", user, Date.now());
      this.revision = randomUUID();
      this.broadcast();
    });
  }

  private async change(type: "reconnect" | "disconnect" | "leave" | "expire", userId: string, now: number) {
    if (this.race && !this.race.match && (type === "leave" || type === "disconnect")) {
      await prisma.game.delete({ where: { id: this.race.id, phase: "COUNTDOWN", results: { none: {} } } });
      this.race = undefined;
      this.reset();
    }
    await updateRoster(this.id, { type, userId }, new Date(now));
    this.ready.delete(userId);
    await this.roster();
    if (!this.race) this.revision = randomUUID();
    if (this.race?.match && this.done()) await this.finish(now);
    else this.broadcast();
    if (type === "leave" || type === "expire") await this.refresh();
  }

  async restore(now: Date) {
    const last = await prisma.$transaction(async tx => {
      const room = await lockRoom(tx, this.id);
      const latest = await tx.game.findFirst({ where: { roomId: this.id }, orderBy: { roundNumber: "desc" } });
      const until = graceDeadline(now, room.games[0]?.deadlineAt);
      await tx.roomMember.updateMany({
        where: { roomId: this.id, OR: [{ reservedUntil: null }, { reservedUntil: { gt: until } }] },
        data: { reservedUntil: until },
      });
      await tx.game.deleteMany({ where: {
        roomId: this.id, phase: { not: "FINISHED" }, results: { none: {} },
      } });
      return latest;
    });
    if (last) {
      this.preset = parsePreset({ mode: last.mode, target: last.target });
      this.round = last.roundNumber! + Number(last.phase === "FINISHED");
    }
    await updateRoster(this.id, { type: "expire" }, now);
    await this.roster();
    this.schedule();
  }

  run(user: string, action: Input, now = Date.now()) {
    return this.enqueue(async () => {
      await this.advance(now);
      if (action.type === "tick") return;
      if (action.type === "reconnect") {
        if (this.members.some(m => m.userId === user)) await this.change("reconnect", user, now);
        return;
      }
      if (!this.connected(user)) return;
      if (action.type === "disconnect") return this.change("disconnect", user, now);
      if (action.type === "key") return this.press(user, action, now);
      if (!("id" in action) || action.id !== this.id) return;
      if ("revision" in action && action.revision !== this.revision) return this.snapshot(user);
      if (action.type === "leaveRoom") return this.change("leave", user, now);
      if (this.race) return;
      if (action.type === "lobby" && this.results.get(user)?.id === action.gameId) {
        this.results.delete(user);
        return this.snapshot(user);
      }
      if (this.results.has(user)) return;
      if (action.type === "roomReady" && user !== this.host) {
        if (action.ready) this.ready.add(user);
        else this.ready.delete(user);
      } else if (action.type === "roomPreset" && user === this.host) {
        if (this.preset.mode === action.preset.mode && this.preset.target === action.preset.target) return;
        this.preset = action.preset;
        this.reset();
      } else if (action.type === "roomStart" && user === this.host) {
        const game = await createRound(this.id, user, this.preset, versions, ids =>
          action.revision === this.revision && ids.length === this.members.length &&
          ids.every(id => this.connected(id) && this.peers.has(id) && (id === user || this.ready.has(id))));
        const start = Date.now() + 3000;
        this.round = game.roundNumber!;
        this.race = {
          id: game.id, start, deadline: start + (game.mode === "WORDS" ? 180 : game.target) * 1000,
          words: passage(Number(game.seed), game.mode === "WORDS" ? game.target : 1500),
          racers: new Map(this.members.map(m => [m.userId, new Racer(m.userId, m.user.tag)])),
        };
        this.reset();
      } else return;
      this.broadcast();
    }).catch(error => {
      if (action.type === "tick" || action.type === "disconnect") {
        console.error("Room update failed", error instanceof Error ? error.name : "unknown");
        clearTimeout(this.timer);
        if (!this.stopped) this.timer = setTimeout(() => this.run(user, action, Date.now()), 1000).unref();
      }
      this.peers.get(user)?.send({ type: "notice", message: "Room changed. Try again." });
      this.snapshot(user);
    });
  }

  private async advance(now: number) {
    const race = this.race;
    if (race && !race.match && now >= race.start) {
      race.match = await startGame(race.id, new Date(race.start));
      this.broadcast();
    }
    if (this.members.some(m => m.reservedUntil && +m.reservedUntil <= now)) {
      await this.change("expire", "", Math.min(now, race?.deadline ?? Infinity));
    }
    if (!race || this.race !== race || now < race.deadline) return;
    if (this.preset.mode === "TIME") {
      for (const racer of race.racers.values()) {
        if (this.connected(racer.id)) racer.elapsed = this.preset.target * 1000;
      }
    }
    await this.finish(race.deadline);
  }

  private async press(user: string, input: Extract<Action, { type: "key" }>, now: number) {
    const race = this.race;
    const me = race?.racers.get(user);
    if (!race?.match || race.id !== input.id || now < race.start || !me || me.elapsed !== null) return;
    if (input.seq !== me.seq + 1) return this.snapshot(user);
    me.press(race.words, this.preset.mode === "WORDS", input.key, now - race.start);
    for (const m of this.members) {
      if (m.userId === user || m.reservedUntil) continue;
      this.peers.get(m.userId)?.send({ type: "roomProgress", id: race.id, tag: me.tag, progress: me.progress });
    }
    if (me.elapsed !== null) {
      if (this.done()) await this.finish(now);
      else this.snapshot(user);
    }
  }

  private done() {
    return this.members.every(m => this.race!.racers.get(m.userId)!.elapsed !== null);
  }

  private async finish(now: number) {
    const race = this.race!;
    const scores = Array.from(race.racers.values(), r => r.result(race.words));
    const game = await finishGame(race.match!, scores, new Date(now));
    this.race = undefined;
    const rows = game.results.map(row => ({
      tag: race.racers.get(row.userId)!.tag, placement: row.placement, elapsed: row.elapsedMs,
      wpm: row.netWpm?.toNumber() ?? null, accuracy: row.accuracy?.toNumber() ?? null,
    })).sort((a, b) => (a.placement ?? 7) - (b.placement ?? 7) || a.tag.localeCompare(b.tag));
    const standings = { rows, id: race.id, round: this.round++, preset: this.preset };
    for (const member of this.members) this.results.set(member.userId, standings);
    this.reset();
    for (const user of race.racers.keys()) this.peers.get(user)?.send({ type: "roomFinished", id: race.id });
    this.broadcast();
  }
}
