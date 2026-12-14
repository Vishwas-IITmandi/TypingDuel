import { z } from "zod";

export const player = z.strictObject({
  tag: z.string(),
  displayName: z.string(),
  avatarRef: z.string().nullable(),
});
const response = z.strictObject({ player: player.nullable() });
const failure = z.strictObject({
  error: z.enum(["unauthorized", "forbidden", "invalid_input", "username_taken",
    "already_onboarded", "unavailable", "not_found", "setup_required", "conflict"]),
});
export type Player = z.infer<typeof player>;
export const username = z.string().trim().regex(/^@?[A-Za-z0-9_]{3,20}$/)
  .transform(value => value.replace(/^@/, "").toLowerCase());

export type ApiError = z.infer<typeof failure>;

export async function apiRequest<T>(token: string | null, signal: AbortSignal, path: string,
  schema: z.ZodType<T>, body?: unknown): Promise<T | ApiError> {
  if (!token) return { error: "unauthorized" } as const;
  const api = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
  const res = await fetch(api + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: "Bearer " + token, ...(body !== undefined && { "Content-Type": "application/json" }) },
    body: JSON.stringify(body),
    keepalive: path === "/api/solo",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    cache: "no-store",
    credentials: "omit",
  });
  const data: unknown = await res.json();
  if (!res.ok) return failure.parse(data);
  return schema.parse(data);
}

export const success = z.strictObject({ ok: z.literal(true) });

export async function playerRequest(token: string | null, signal: AbortSignal, tag?: string) {
  const result = await apiRequest(token, signal, tag === undefined ? "/api/me" : "/api/onboarding",
    response, tag === undefined ? undefined : { username: username.parse(tag) });
  if (tag !== undefined && "player" in result && result.player?.tag !== tag) throw new Error("Unexpected player");
  return result;
}
