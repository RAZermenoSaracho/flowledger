import { prisma } from "../../../db/prisma.js";

/** Removes the caller's own subscription for `endpoint`; a missing or foreign endpoint is a silent no-op so existence is never revealed. */
export async function deletePushSubscription(userId: string, endpoint: string) {
  await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
}

/** Removes every push subscription of `userId`, e.g. when a session ends so a shared browser stops receiving that user's alerts. */
export async function deleteAllPushSubscriptions(userId: string) {
  await prisma.pushSubscription.deleteMany({ where: { userId } });
}
