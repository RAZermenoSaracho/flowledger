import { MAX_PUSH_SUBSCRIPTIONS_PER_USER, type PushSubscribeInput } from "@flowledger/shared";
import { prisma } from "../../../db/prisma.js";

/**
 * Stores a device subscription for `userId`; an endpoint already stored is updated and re-bound to this user, so a shared
 * browser only ever notifies whoever subscribed last. In the same transaction, the user's oldest subscriptions beyond
 * `MAX_PUSH_SUBSCRIPTIONS_PER_USER` are deleted.
 */
export async function upsertPushSubscription(userId: string, input: PushSubscribeInput) {
  const data = {
    userId,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
    userAgent: input.userAgent ?? null,
    createdAt: new Date()
  };
  return prisma.$transaction(async (tx) => {
    const subscription = await tx.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      create: { endpoint: input.endpoint, ...data },
      update: data,
      select: { id: true, createdAt: true }
    });
    const stale = await tx.pushSubscription.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip: MAX_PUSH_SUBSCRIPTIONS_PER_USER,
      select: { id: true }
    });
    if (stale.length > 0) {
      await tx.pushSubscription.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } });
    }
    return subscription;
  });
}
