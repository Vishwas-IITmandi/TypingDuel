import { z } from "zod";
import { prisma } from "./db.js";
import { Prisma } from "./generated/prisma/client.js";
import { normalizeTag } from "./social.js";

export const claimInput = z.strictObject({
  username: z.string().trim().regex(/^@?[A-Za-z0-9_]{3,20}$/).transform(normalizeTag),
});

export const fields = { tag: true, displayName: true, avatarRef: true } as const;
export const identity = z.strictObject({
  tag: z.string(),
  displayName: z.string(),
  avatarRef: z.string().nullable(),
});
export const playerResponse = z.strictObject({
  player: identity.nullable(),
});

export function playerFor(clerkUserId: string) {
  return prisma.user.findUnique({ where: { clerkUserId }, select: fields });
}

export async function claimPlayer(clerkUserId: string, tag: string) {
  // Both unique indexes participate in this one insert, even across API instances.
  try {
    const player = await prisma.user.create({
      data: { clerkUserId, tag, displayName: tag }, select: fields,
    });
    return { status: 201, body: { player } } as const;
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      throw error;
    }
    const player = await playerFor(clerkUserId);
    if (player?.tag === tag) return { status: 200, body: { player } } as const;
    if (player) return { status: 409, body: { error: "already_onboarded" } } as const;
    if (await prisma.user.findUnique({ where: { tag }, select: { id: true } })) {
      return { status: 409, body: { error: "username_taken" } } as const;
    }
    throw error;
  }
}
