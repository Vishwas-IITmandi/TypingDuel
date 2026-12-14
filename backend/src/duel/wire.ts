// Shared by the browser and the live server. Keep this module browser-safe.
import { z } from "zod";

const id = z.uuid();
const count = z.int().nonnegative();
const tag = z.string().regex(/^[a-z0-9_]{3,20}$/);
const preset = z.union([
  z.strictObject({ mode: z.literal("TIME"), target: z.literal([15, 30, 60]) }),
  z.strictObject({ mode: z.literal("WORDS"), target: z.literal([10, 25, 50]) }),
]);
const invitation = z.strictObject({ id, tag, preset, expires: count });
const progress = z.strictObject({ index: count, offset: count, elapsed: count.nullable() });
const performance = z.strictObject({
  tag, elapsed: count.nullable(), wpm: z.number().nonnegative().nullable(),
  accuracy: z.number().min(0).max(100).nullable(),
  completion: z.enum(["COMPLETED", "FORFEIT", "ENDED_EARLY", "DNF"]),
  outcome: z.enum(["WIN", "LOSS", "DRAW"]).nullable(),
});

export const command = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("auth"), token: z.string().min(1).max(12000), resume: id.optional() }),
  z.strictObject({ type: z.literal("sync"), sent: z.number().nonnegative() }),
  z.strictObject({ type: z.literal("challenge"), tag, preset }),
  z.strictObject({ type: z.literal(["accept", "reject", "cancel", "ready", "quit", "rematch"]), id }),
  z.strictObject({ type: z.literal("key"), id, seq: count.positive(), key: z.string().regex(/^(?:[ -~]|Backspace)$/) }),
]);

export const event = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("hello"), now: count }),
  z.strictObject({ type: z.literal("clock"), sent: z.number(), now: count }),
  z.strictObject({ type: z.literal("inbox"), incoming: invitation.nullable(), outgoing: invitation.nullable() }),
  z.strictObject({ type: z.literal("notice"), message: z.string() }),
  z.strictObject({ type: z.literal("cancelled"), id }),
  z.strictObject({
    type: z.literal("game"), id, preset, phase: z.enum(["WAITING", "COUNTDOWN", "ACTIVE"]),
    start: count.nullable(), deadline: count.nullable(), words: z.array(z.string().regex(/^[a-z]+$/)).min(1),
    tag, rival: tag, progress, seq: count, typed: z.array(z.string().max(32)).min(1), elapsed: count.nullable(),
  }),
  z.strictObject({ type: z.literal("progress"), id, progress }),
  z.strictObject({ type: z.literal("result"), id, preset, me: performance, rival: performance, duration: count }),
]);

export type Command = z.infer<typeof command>;
export type Event = z.infer<typeof event>;
export type GameView = Extract<Event, { type: "game" }>;
export type Result = Extract<Event, { type: "result" }>;
export type Invitation = z.infer<typeof invitation>;
export type Preset = z.infer<typeof preset>;
export type Action = Exclude<Command, { type: "auth" | "sync" }>;
export const parsePreset = (value: unknown) => preset.parse(value);
