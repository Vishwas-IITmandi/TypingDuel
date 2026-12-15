import { prisma } from "../db.js";
import { createRoom, joinRoom } from "../rooms.js";
import { acceptInvite, invite } from "../invites.js";
import { findPlayer } from "../social.js";
import { Lobby } from "./lobby.js";
import { versions } from "./match.js";
import type { Peer } from "./socket.js";
import type { Action } from "./wire.js";

const reasons = new Map([
  ["Room full", "Room full. Try again when a seat opens."],
  ["Round in progress", "Round in progress. Try again between rounds."],
  ["Room closed", "Room closed. Ask for a new link."],
  ["Already seated", "Leave your current room first."],
  ["Invite unavailable: already playing", "Finish your duel first."],
  ["Waiting for a member to reconnect", "Waiting for a member to reconnect."],
]);

export class Rooms {
  private rooms = new Map<string, Lobby>();
  private codes = new Map<string, Lobby>();
  private seats = new Map<string, Lobby>();

  constructor(private peers: Map<string, Peer>, private refresh: () => Promise<void>) {}

  private register(id: string, code: string) {
    const lobby = new Lobby(id, code, this.peers, this.refresh, (previous, current) => {
      for (const user of previous) if (this.seats.get(user) === lobby) this.seats.delete(user);
      for (const user of current) this.seats.set(user, lobby);
      if (!current.length) {
        this.rooms.delete(id);
        this.codes.delete(code);
      }
    });
    this.rooms.set(id, lobby);
    this.codes.set(code, lobby);
    return lobby;
  }

  async recover(ids?: string[]) {
    const now = new Date();
    const open = await prisma.room.findMany({ where: { closedAt: null, id: ids && { in: ids } } });
    for (const room of open) {
      const lobby = this.register(room.id, room.joinCode);
      await lobby.restore(now);
    }
  }

  async stop() {
    await Promise.all(Array.from(this.rooms.values(), room => room.stop()));
  }

  async connect(peer: Peer) {
    const lobby = this.seats.get(peer.id);
    if (lobby) await lobby.run(peer.id, { type: "reconnect" });
    if (!this.seats.has(peer.id)) peer.send({ type: "room", room: null });
  }

  disconnect(peer: Peer) {
    return this.seats.get(peer.id)?.run(peer.id, { type: "disconnect" });
  }

  async handle(peer: Peer, action: Action, received: number) {
    const user = peer.id;
    const current = this.seats.get(user);
    try {
      switch (action.type) {
        case "createRoom": {
          const room = await createRoom(user);
          const lobby = this.register(room.id, room.joinCode);
          await lobby.admit(user);
          break;
        }
        case "joinRoom": {
          const lobby = this.codes.get(action.code);
          if (!lobby) throw new Error("Room closed");
          await lobby.admit(user, () => joinRoom(action.code, user));
          break;
        }
        case "accept": {
          const row = await prisma.gameInvite.findFirst({
            where: { id: action.id, recipientId: user, kind: "ROOM" }, select: { roomId: true },
          });
          if (!row?.roomId) return false;
          const lobby = this.rooms.get(row.roomId);
          if (!lobby) throw new Error("Room closed");
          await lobby.admit(user, () => acceptInvite(action.id, user, versions));
          break;
        }
        case "roomInvite": {
          if (current?.id !== action.id) throw new Error();
          const friend = await findPlayer(action.tag);
          if (!friend) throw new Error();
          await invite(user, friend.id, { kind: "ROOM", roomId: action.id });
          break;
        }
        case "key":
        case "roomPreset":
        case "roomReady":
        case "roomStart":
        case "lobby":
        case "leaveRoom":
          if (current) await current.run(user, action, received);
          return true;
        default: return false;
      }
    } catch (error) {
      peer.send({ type: "notice", message: reasons.get(error instanceof Error ? error.message : "") ??
        "Room unavailable. Check the code or invitation." });
    }
    await this.refresh();
    return true;
  }
}
