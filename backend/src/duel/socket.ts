import type { Server } from "node:http";
import { clerkClient } from "@clerk/express";
import { WebSocketServer, WebSocket } from "ws";
import { viewerFor } from "../community.js";
import { command, event, type Action, type Event } from "./wire.js";

const origin = process.env.FRONTEND_ORIGIN || "http://localhost:3000";

async function authenticate(token: string) {
  const state = await clerkClient.authenticateRequest(new Request(origin, {
    headers: { Authorization: "Bearer " + token },
  }), { authorizedParties: [origin], acceptsToken: "session_token" });
  const auth = state.toAuth();
  if (!auth?.isAuthenticated || !auth.userId || !auth.sessionId) return null;
  return { user: auth.userId, session: auth.sessionId, expires: auth.sessionClaims.exp * 1000 };
}

export type Peer = { id: string; tag: string; send: (message: Event) => void };
export interface Handler {
  connect(peer: Peer, resume?: string): Promise<void>;
  disconnect(peer: Peer): void;
  receive(peer: Peer, message: Action, received: number): Promise<void>;
}

export function attachSockets(server: Server, live: Handler, verify = authenticate) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 16384 });
  const owners = new Map<string, WebSocket>();
  server.on("upgrade", (req, socket, head) => {
    if (req.url !== "/duel" || req.headers.origin !== origin) return socket.destroy();
    sockets.handleUpgrade(req, socket, head, ws => {
      let peer: Peer | undefined;
      let session: string | undefined;
      let expires = Date.now() + 10000;
      let pong = true;
      let pending = 0;
      let chain = Promise.resolve();
      function send(message: Event) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (Date.now() >= expires || ws.bufferedAmount > 262144) return ws.terminate();
        ws.send(JSON.stringify(event.parse(message)));
      }
      const heartbeat = setInterval(() => {
        if (!pong || Date.now() >= expires) return ws.terminate();
        pong = false;
        ws.ping();
      }, 4000);
      ws.on("pong", () => { pong = true; });
      ws.on("close", () => {
        clearInterval(heartbeat);
        if (peer && owners.get(peer.id) === ws) {
          owners.delete(peer.id);
          live.disconnect(peer);
        }
      });
      ws.on("error", () => ws.terminate());

      async function handle(data: string, received: number) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (Date.now() >= expires) return ws.close(4401);
        let message;
        try {
          message = command.parse(JSON.parse(data));
        } catch {
          return ws.close(4400);
        }
        if (message.type === "auth") {
          const identity = await verify(message.token).catch(() => null);
          if (!identity || identity.expires <= Date.now() || (session && session !== identity.session)) {
            return ws.close(4401);
          }
          const player = await viewerFor(identity.user);
          if (!player) return ws.close(4403);
          if (ws.readyState !== WebSocket.OPEN) return;
          if (peer && peer.id !== player.id) return ws.close(4401);
          expires = identity.expires;
          if (peer) return;
          if (owners.has(player.id)) return ws.close(4409);
          owners.set(player.id, ws);
          session = identity.session;
          peer = { id: player.id, tag: player.tag, send };
          send({ type: "hello", now: Date.now() });
          return live.connect(peer, message.resume);
        }
        if (!peer) return ws.close(4401);
        if (message.type === "sync") return send({ type: "clock", sent: message.sent, now: Date.now() });
        await live.receive(peer, message, received);
      }

      ws.on("message", (data, binary) => {
        if (binary || ++pending > 256) return ws.close(4400);
        const received = Date.now();
        chain = chain.then(() => handle(data.toString(), received))
          .catch(() => ws.close(1011)).finally(() => { pending--; });
      });
    });
  });
  return sockets;
}
