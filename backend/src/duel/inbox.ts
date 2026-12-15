import { prisma } from "../db.js";
import { expireChallenges } from "../invites.js";
import type { Peer } from "./socket.js";
import { parsePreset, type Invitation } from "./wire.js";

type Mail = { incoming: Invitation | null; outgoing: Invitation | null; sent: Invitation[] };

// Rebuild from committed rows on login and mutations. One wake-up for the earliest
// deadline, even when a recipient has several invitations or is currently offline.
export class Inbox {
  private previous = new Map<Peer, Mail>();
  private timer?: NodeJS.Timeout;
  private queue = Promise.resolve();
  private peers: Map<string, Peer>;

  constructor(peers: Map<string, Peer>) { this.peers = peers; }

  refresh = () => {
    this.queue = this.queue.then(() => this.publish()).catch(() => {
      console.error("Could not refresh invitations");
      this.schedule(1000);
    });
    return this.queue;
  };

  private schedule(delay: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(this.refresh, Math.max(1, delay)).unref();
  }

  private async publish() {
    await expireChallenges();
    const prior = Array.from(this.previous.values()).flatMap(p => p.outgoing?.id ?? []);
    const rows = await prisma.gameInvite.findMany({
      where: { OR: [{ status: "PENDING" }, { id: { in: prior } }] },
      include: { sender: { select: { tag: true } }, recipient: { select: { tag: true } } },
      orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
    });
    const pending = rows.filter(r => r.status === "PENDING");
    clearTimeout(this.timer);
    if (pending.length) this.schedule(+pending[0].expiresAt - Date.now());
    const next = new Map<Peer, Mail>();
    const view = (row: typeof rows[number] | undefined, side: "sender" | "recipient") => row ? {
      id: row.id, tag: row[side].tag, expires: +row.expiresAt,
      preset: row.kind === "ROOM" ? null : parsePreset({ mode: row.mode, target: row.target }),
    } : null;
    for (const peer of this.peers.values()) {
      const outgoing = view(pending.find(r => r.kind === "DUEL" && r.senderId === peer.id), "recipient");
      const sent = pending.filter(r => r.kind === "ROOM" && r.senderId === peer.id).map(r => view(r, "recipient")!);
      const last = this.previous.get(peer);
      const queue = pending.filter(r => r.recipientId === peer.id);
      const incoming = view(queue.find(r => r.id === last?.incoming?.id) ?? queue[0], "sender");
      next.set(peer, { incoming, outgoing, sent });
      if (last && last.incoming?.id === incoming?.id && last.outgoing?.id === outgoing?.id &&
        last.sent.length === sent.length && sent.every((s, i) => last.sent[i].id === s.id)) continue;
      peer.send({ type: "inbox", incoming, outgoing, sent });
      if (last?.outgoing && !outgoing) {
        const status = rows.find(r => r.id === last.outgoing?.id)?.status;
        if (status !== "ACCEPTED") peer.send({ type: "notice", message:
          status === "DECLINED" ? "Challenge declined." :
          status === "EXPIRED" ? "Challenge expired." : "Challenge cancelled." });
      }
    }
    this.previous = next;
  }
}
