import type { PushSubscribeInput } from "@flowledger/shared";
import { prisma } from "../../../db/prisma.js";

/** Stores a device subscription for `userId`; an endpoint already stored is updated and re-bound to this user, so a shared browser only ever notifies whoever subscribed last. */
export async function upsertPushSubscription(userId: string, input: PushSubscribeInput) {
  const data = {
    userId,
    p256dh: input.keys.p256dh,
    auth: input.keys.auth,
    userAgent: input.userAgent ?? null
  };
  return prisma.pushSubscription.upsert({
    where: { endpoint: input.endpoint },
    create: { endpoint: input.endpoint, ...data },
    update: data,
    select: { id: true, createdAt: true }
  });
}
