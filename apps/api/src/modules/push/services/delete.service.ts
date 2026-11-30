import { prisma } from "../../../db/prisma.js";

/** Removes the caller's own subscription for `endpoint`; a missing or foreign endpoint is a silent no-op so existence is never revealed. */
export async function deletePushSubscription(userId: string, endpoint: string) {
  await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
}
