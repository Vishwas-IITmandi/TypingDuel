import type { useSession } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { apiRequest, player as identity, username, type ApiError } from "@/account/player";

const count = z.int().nonnegative();
const outcomes = { wins: count, losses: count, draws: count };
const summary = z.strictObject({
  plays: count, completed: count, averageWpm: z.number().nullable(), averageAccuracy: z.number().nullable(),
});
const stats = z.strictObject({
  solo: summary,
  duel: summary.extend(outcomes),
  room: summary.extend({ wins: count, dnf: count }),
  headToHead: z.strictObject(outcomes).optional(),
  bests: z.array(z.strictObject({
    category: z.enum(["SOLO", "DUEL", "ROOM"]),
    mode: z.enum(["TIME", "WORDS"]), target: count,
    netWpm: z.number(), accuracy: z.number(),
  })),
});

export const profileResponse = z.strictObject({
  player: identity,
  relationship: z.enum(["self", "friend", "incoming", "outgoing", "none", "blocked"]),
  stats: stats.nullable(),
});
export const lists = z.strictObject({
  friends: identity.array(), incoming: identity.array(), outgoing: identity.array(), blocked: identity.array(),
});
export const change = z.strictObject({
  tag: username,
  action: z.enum(["request", "accept", "decline", "cancel", "unfriend", "block", "unblock"]),
});

export type Profile = z.infer<typeof profileResponse>;
export type Action = z.infer<typeof change>["action"];
export type Session = NonNullable<ReturnType<typeof useSession>["session"]>;

type State<T> = { data: T; error?: never } | { data?: never; error: ApiError["error"] } | null;

export function useRead<T extends object>(session: Session, path: string, schema: z.ZodType<T>) {
  const [state, setState] = useState<State<T>>(null);
  const current = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    return session.getToken()
      .then(token => apiRequest(token, signal, path, schema))
      .then(result => {
        if (!signal.aborted) setState("error" in result ? result as ApiError : { data: result });
      })
      .catch(() => {
        if (!signal.aborted) setState({ error: "unavailable" });
      });
  }, [session, path, schema]);

  useEffect(() => {
    void load();
    window.addEventListener("focus", load);
    window.addEventListener("duel-finished", load);
    window.addEventListener("room-finished", load);
    return () => {
      current.current?.abort();
      window.removeEventListener("focus", load);
      window.removeEventListener("duel-finished", load);
      window.removeEventListener("room-finished", load);
    };
  }, [load]);
  return { state, load };
}
