import { z } from "zod";
import { prisma } from "./db.js";
import { Prisma } from "./generated/prisma/client.js";
import { saveSolo } from "./games.js";

const amount = z.int().min(0).max(1_000_000);
export const soloInput = z.strictObject({
  id: z.uuid(), seed: z.int().min(0).max(4294967295), isRetry: z.boolean(),
  mode: z.enum(["TIME", "WORDS"]), target: z.int(),
  elapsedMs: z.int().positive().max(86_400_000),
  netWpm: z.number().min(0).max(100_000), rawWpm: z.number().min(0).max(100_000),
  consistency: z.number().min(0).max(100),
  attempts: amount, mistakes: amount, correct: amount, incorrect: amount, extra: amount, missed: amount,
}).refine(r => r.mode === "TIME"
  ? [15, 30, 60].includes(r.target) && r.elapsedMs === r.target * 1000
  : [10, 25, 50].includes(r.target) && r.attempts >= r.target)
  .refine(r => r.attempts > 0 && r.mistakes <= r.attempts &&
    r.correct + r.incorrect + r.extra <= r.attempts && r.netWpm <= r.rawWpm);

export async function recordSolo(actor: string, input: z.infer<typeof soloInput>) {
  const { id, seed, isRetry, mode, target, ...score } = input;
  try {
    await saveSolo(actor, {
      id, seed: BigInt(seed), isRetry, mode, target,
      wordListVersion: "english-v1", scoringVersion: "solo-v1",
    }, score);
    return true;
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    // A repeated delivery after a lost response must never overwrite an earlier result.
    const existing = await prisma.gameResult.findFirst({
      where: { gameId: id, userId: actor, game: { category: "SOLO" } }, select: { gameId: true },
    });
    return !!existing;
  }
}
