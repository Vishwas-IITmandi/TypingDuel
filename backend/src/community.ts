import { z } from "zod";
import { prisma } from "./db.js";
import { Prisma } from "./generated/prisma/client.js";
import { claimInput, fields, identity } from "./players.js";
import { changeFriendship, findPlayer, pair, RelationshipError } from "./social.js";
import { profile } from "./stats.js";

export const username = claimInput.shape.username;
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
export const success = z.strictObject({ ok: z.literal(true) });

export function viewerFor(clerkUserId: string) {
  return prisma.user.findUnique({ where: { clerkUserId }, select: { id: true, ...fields } });
}

export async function friendsOf(id: string) {
  const [relations, blocks] = await prisma.$transaction([
    prisma.friendship.findMany({
      where: { OR: [{ lowUserId: id }, { highUserId: id }] },
      select: {
        lowUserId: true, requestedById: true, status: true,
        low: { select: fields }, high: { select: fields },
      },
      orderBy: { requestedAt: "desc" },
    }),
    prisma.userBlock.findMany({
      where: { blockerId: id }, select: { blocked: { select: fields } }, orderBy: { createdAt: "desc" },
    }),
  ]);
  const result: z.infer<typeof lists> = {
    friends: [], incoming: [], outgoing: [], blocked: blocks.map(row => row.blocked),
  };
  for (const row of relations) {
    const key = row.status === "ACCEPTED" ? "friends" : row.requestedById === id ? "outgoing" : "incoming";
    result[key].push(row.lowUserId === id ? row.high : row.low);
  }
  result.friends.sort((a, b) => a.tag.localeCompare(b.tag));
  return lists.parse(result);
}

async function pendingState(actor: string, other: string) {
  const block = await prisma.userBlock.findUnique({
    where: { blockerId_blockedId: { blockerId: actor, blockedId: other } },
  });
  if (block) return "blocked";
  const row = await prisma.friendship.findUnique({ where: { lowUserId_highUserId: pair(actor, other) } });
  if (!row || row.status !== "PENDING") return "none";
  return row.requestedById === actor ? "outgoing" : "incoming";
}

export async function readProfile(viewer: NonNullable<Awaited<ReturnType<typeof viewerFor>>>, tag?: string) {
  const target = tag ? await findPlayer(tag) : viewer;
  if (!target) return null;
  const data = await profile(viewer.id, target.id);
  const { tag: handle, displayName, avatarRef } = data;
  const player = { tag: handle, displayName, avatarRef };
  if (!("bests" in data)) {
    return profileResponse.parse({
      player, relationship: await pendingState(viewer.id, target.id), stats: null,
    });
  }

  const averages = (row: typeof data.solo) => {
    return {
      ...row,
      averageWpm: row.averageWpm?.toNumber() ?? null,
      averageAccuracy: row.averageAccuracy?.toNumber() ?? null,
    };
  };
  return profileResponse.parse({
    player, relationship: viewer.id === target.id ? "self" : "friend",
    stats: {
      solo: averages(data.solo), duel: averages(data.duel), room: averages(data.room),
      headToHead: data.headToHead,
      bests: data.bests.map(({ category, mode, target, netWpm, accuracy }) => ({
        category, mode, target, netWpm: netWpm.toNumber(), accuracy: accuracy.toNumber(),
      })),
    },
  });
}

export async function applyChange(actor: string, input: z.infer<typeof change>) {
  const target = await findPlayer(input.tag);
  if (!target) return "not_found";
  if (actor === target.id) return "invalid_input";
  try {
    await changeFriendship(actor, target.id, input.action);
    return "ok";
  } catch (error) {
    if (error instanceof RelationshipError || (error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2025"].includes(error.code))) return "conflict";
    throw error;
  }
}
