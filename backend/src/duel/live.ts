import { prisma } from "../db.js";
import { acceptInvite, closeChallenge, invite } from "../invites.js";
import { findPlayer } from "../social.js";
import { Inbox } from "./inbox.js";
import { abandon, Match, report, versions } from "./match.js";
import { Racer } from "./score.js";
import { Rooms } from "./rooms.js";
import type { Handler, Peer } from "./socket.js";
import type { Action } from "./wire.js";

export class Live implements Handler {
  private peers = new Map<string, Peer>();
  private matches = new Map<string, Match>();
  private recovery?: Promise<void>;
  private recover: () => Promise<void>;
  readonly inbox = new Inbox(this.peers);
  readonly rooms = new Rooms(this.peers, this.inbox.refresh);

  constructor(recover?: () => Promise<void>) {
    this.recover = recover ?? (async () => {
      await abandon();
      await this.rooms.recover();
    });
  }

  async connect(peer: Peer, resume?: string) {
    // Defer database work until an authenticated player connects. The health
    // check and anonymous practice work even with no database configured.
    this.peers.set(peer.id, peer);
    this.recovery ??= this.recover().catch(error => {
      this.recovery = undefined;
      throw error;
    });
    await this.recovery;
    if (this.peers.get(peer.id) !== peer) return;
    const match = this.matches.get(peer.id);
    if (match) await match.run(peer.id, { type: "join" });
    else {
      await this.rooms.connect(peer);
      if (resume) await report(peer, resume);
    }
    await this.inbox.refresh();
  }

  disconnect(peer: Peer) {
    if (this.peers.get(peer.id) !== peer) return;
    this.peers.delete(peer.id);
    void this.rooms.disconnect(peer);
    void this.matches.get(peer.id)?.run(peer.id, { type: "drop" });
    void this.inbox.refresh();
  }

  async receive(peer: Peer, action: Action, received: number) {
    if (this.peers.get(peer.id) !== peer) return;
    const match = this.matches.get(peer.id);
    if (action.type === "ready" || (action.type === "key" && match) || action.type === "quit") {
      if (match && match.id === action.id) await match.run(peer.id, action, received);
      return;
    }
    if (match) return;
    if (await this.rooms.handle(peer, action, received)) return;
    try {
      switch (action.type) {
        case "challenge": {
          const friend = await findPlayer(action.tag);
          if (!friend) throw new Error("Missing friend");
          await invite(peer.id, friend.id, { kind: "DUEL", ...action.preset });
          break;
        }
        case "rematch": {
          const game = await prisma.game.findFirstOrThrow({
            where: { id: action.id, category: "DUEL", phase: "FINISHED", results: { some: { userId: peer.id } } },
            include: { results: { select: { userId: true } } },
          });
          const rival = game.results.find(r => r.userId !== peer.id)!;
          await invite(peer.id, rival.userId, { kind: "DUEL", mode: game.mode, target: game.target });
          break;
        }
        case "reject":
        case "cancel":
          await closeChallenge(action.id, peer.id, action.type);
          break;
        case "accept": {
          const row = await acceptInvite(action.id, peer.id, versions, true);
          const racers = [new Racer(row.senderId, row.sender.tag), new Racer(row.recipientId, row.recipient.tag)];
          const round = new Match(row.acceptedGame!, racers, this.peers, () => {
            for (const racer of racers) this.matches.delete(racer.id);
          });
          for (const racer of racers) this.matches.set(racer.id, round);
          break;
        }
      }
    } catch {
      peer.send({ type: "notice", message: "Challenge unavailable. Check your invitations and friends." });
    }
    await this.inbox.refresh();
  }
}
