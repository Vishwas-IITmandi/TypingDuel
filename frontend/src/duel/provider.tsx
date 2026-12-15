"use client";

import { useSession } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { command, event, type Action, type Command, type GameView, type Invitation, type Result, type RoomView } from "@duel/wire";
import { clearEntry } from "@/rooms/entry";
import type { Session } from "@/social/api";
import { edit } from "@duel/input";

type State = {
  status: "connecting" | "online" | "duplicate" | "setup";
  incoming?: Invitation | null;
  outgoing?: Invitation | null;
  sent?: Invitation[];
  room?: RoomView | null;
  game?: GameView;
  result?: Result;
  notice?: string;
  offset: number;
};
const initial: State = { status: "connecting", offset: 0 };

class Connection {
  private state = initial;
  private listeners = new Set<() => void>();
  private socket?: WebSocket;
  private storageKey: string;
  private timeout?: number;
  private acceptingRoom = false;

  constructor(sessionId: string) {
    this.storageKey = "duel:" + sessionId;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  read = () => this.state;
  private update(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach(listener => listener());
  }
  private notify(notice: string) {
    this.update({ notice });
    window.clearTimeout(this.timeout);
    this.timeout = window.setTimeout(() => this.update({ notice: undefined }), 4000);
  }
  private write(message: Command) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(command.parse(message)));
    return true;
  }
  send = (message: Action) => {
    if (this.state.status !== "online" || !this.write(message)) return false;
    if (message.type === "accept") this.acceptingRoom = this.state.incoming?.preset === null;
    return true;
  };
  press = (key: string) => {
    const { room, offset } = this.state;
    const game = room?.race ?? this.state.game;
    if (!game || game.phase !== "ACTIVE" || game.elapsed !== null || !/^(?:[ -~]|Backspace)$/.test(key)
      || performance.now() + offset >= game.deadline!) return;
    const next = edit(game.words, game.typed, key, ("preset" in game ? game.preset : room!.preset).mode === "WORDS");
    const seq = game.seq + 1;
    if (this.send({ type: "key", id: game.id, seq, key })) {
      if ("preset" in game) this.update({ game: { ...game, typed: next.typed, seq } });
      else if (room) this.update({ room: { ...room, race: { ...game, typed: next.typed, seq } } });
    }
  };
  dismiss = () => {
    sessionStorage.removeItem(this.storageKey);
    this.update({ result: undefined });
  };

  start(session: Session, navigate: (path: string) => void) {
    const url = new URL("/duel", process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000");
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    let retry: number;
    let renewal: number;
    let sync: number;
    const ping = () => this.write({ type: "sync", sent: performance.now() });
    const stop = () => {
      window.clearInterval(renewal);
      window.clearInterval(sync);
      window.clearTimeout(retry);
    };
    const connect = () => {
      const ws = new WebSocket(url);
      let restoring = true;
      this.socket = ws;
      const login = async () => {
        try {
          const token = await session.getToken({ skipCache: true });
          if (!token || this.socket !== ws) return ws.close();
          const resume = sessionStorage.getItem(this.storageKey) ?? undefined;
          this.write({ type: "auth", token, resume });
        } catch {
          ws.close();
        }
      };
      ws.onopen = () => {
        if (this.socket !== ws) return ws.close();
        void login();
        renewal = window.setInterval(login, 30000);
      };
      ws.onmessage = frame => {
        if (this.socket !== ws) return;
        let message;
        try {
          message = event.parse(JSON.parse(frame.data));
        } catch {
          return ws.close();
        }
        switch (message.type) {
          case "hello":
            this.update({ status: "online", offset: message.now - performance.now() });
            ping();
            sync = window.setInterval(ping, 5000);
            break;
          case "clock": {
            const now = performance.now();
            if (now - message.sent < 1000) this.update({ offset: message.now - (message.sent + now) / 2 });
            break;
          }
          case "notice":
            this.notify(message.message);
            break;
          case "room": {
            const room = message.room;
            const local = this.state.room?.race;
            // A roster broadcast may cross locally predicted keystrokes.
            // Only a fresh connection needs to rewind to the server sequence.
            if (!restoring && room?.race && local?.id === room.race.id &&
              room.race.elapsed === null && local.seq > room.race.seq) {
              room.race = { ...room.race, typed: local.typed, seq: local.seq };
            }
            restoring = false;
            if (room && !this.state.room) {
              this.dismiss();
              clearEntry();
            }
            this.update({ room, notice: undefined });
            if (room && this.acceptingRoom && location.pathname !== "/rooms") navigate("/rooms");
            this.acceptingRoom = false;
            break;
          }
          case "roomProgress": {
            const room = this.state.room;
            if (room?.race?.id === message.id) {
              const { tag, progress } = message;
              this.update({ room: { ...room, members: room.members.map(m => m.tag === tag ? { ...m, progress } : m) } });
            }
            break;
          }
          case "roomFinished":
            window.dispatchEvent(new Event("room-finished"));
            break;
          case "inbox":
            if (message.outgoing && this.state.result) this.dismiss();
            this.update({ incoming: message.incoming, outgoing: message.outgoing, sent: message.sent });
            break;
          case "game": {
            const entering = this.state.game?.id !== message.id;
            sessionStorage.setItem(this.storageKey, message.id);
            this.update({ game: message, result: undefined, incoming: null, outgoing: null, notice: undefined });
            if (entering && location.pathname !== "/duel") navigate("/duel");
            break;
          }
          case "progress":
            if (this.state.game?.id === message.id) {
              this.update({ game: { ...this.state.game, progress: message.progress } });
            }
            break;
          case "cancelled":
            sessionStorage.removeItem(this.storageKey);
            this.update({ game: undefined });
            this.notify("Duel cancelled. No score recorded.");
            break;
          case "result":
            sessionStorage.setItem(this.storageKey, message.id);
            this.update({ result: message, game: undefined });
            window.dispatchEvent(new Event("duel-finished"));
            break;
        }
      };
      ws.onclose = ({ code }) => {
        if (this.socket !== ws) return;
        stop();
        const status = code === 4409 ? "duplicate" : code === 4403 ? "setup" : "connecting";
        if (code === 4401 || status !== "connecting") this.state = initial;
        this.update({ status });
        retry = window.setTimeout(connect, status === "connecting" ? 1000 : 4000);
      };
    };
    connect();
    window.addEventListener("focus", ping);
    return () => {
      stop();
      window.clearTimeout(this.timeout);
      window.removeEventListener("focus", ping);
      this.socket?.close();
      this.socket = undefined;
      this.state = initial;
    };
  }
}

const Context = createContext<Connection | null>(null);
export function useDuel() {
  const connection = useContext(Context)!;
  const state = useSyncExternalStore(connection.subscribe, connection.read, () => initial);
  return { ...state, connection };
}

export function DuelProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const router = useRouter();
  const connection = useMemo(() => new Connection(session?.id ?? ""), [session?.id]);
  useEffect(() => {
    if (session) return connection.start(session, path => router.push(path));
  }, [session, connection, router]);
  return <Context.Provider value={connection}>{children}</Context.Provider>;
}
