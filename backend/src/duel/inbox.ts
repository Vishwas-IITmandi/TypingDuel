import { prisma } from "../db.js";
import { expireChallenges } from "../invites.js";
import type { Peer } from "./socket.js";
import { parsePreset, type Invitation } from "./wire.js";

// Rebuild from committed rows on login and mutations. One wake-up for the earliest
// deadline, even when a recipient has several invitations or is currently offline.
export class Inbox {
  private previous = new Map<Peer, { incoming: Invitation | null; outgoing: Invitation | null }>();
  private timer?: NodeJS.Timeout;
  private queue = Promise.resolve();
  private peers: Map<string, Peer>;

  constructor(peers: Map<string, Peer>) { this.peers = peers; }

  refresh = () => {
    this.queue = this.queue.then(() => this.publish()).catch(() => {
      console.error("Could not refresh duel invitations");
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
      where: { kind: "DUEL", OR: [{ status: "PENDING" }, { id: { in: prior } }] },
      include: { sender: { select: { tag: true } }, recipient: { select: { tag: true } } },
      orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
    });
    const pending = rows.filter(r => r.status === "PENDING");
    clearTimeout(this.timer);
    if (pending.length) this.schedule(+pending[0].expiresAt - Date.now());
    const next = new Map<Peer, { incoming: Invitation | null; outgoing: Invitation | null }>();
    const view = (row: typeof rows[number] | undefined, side: "sender" | "recipient") => row ? {
      id: row.id, tag: row[side].tag, expires: +row.expiresAt,
      preset: parsePreset({ mode: row.mode, target: row.target }),
    } : null;
    for (const peer of this.peers.values()) {
      const outgoing = view(pending.find(r => r.senderId === peer.id), "recipient");
      const incoming = view(pending.find(r => r.recipientId === peer.id), "sender");
      const last = this.previous.get(peer);
      next.set(peer, { incoming, outgoing });
      if (last && last.incoming?.id === incoming?.id && last.outgoing?.id === outgoing?.id) continue;
      peer.send({ type: "inbox", incoming, outgoing });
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
