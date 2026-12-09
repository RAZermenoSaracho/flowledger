import { describeError } from "../../../utils/describeError.js";
import { prisma } from "../../../db/prisma.js";
import { notificationTargetPath, pushBodyForType } from "../utils/notificationPush.js";
import { sendPush } from "../utils/pushSender.js";

/** Notifications older than this are never pushed, so an outage or a fresh deploy cannot flood devices. */
export const PUSH_WINDOW_MS = 10 * 60 * 1000;
const BATCH_SIZE = 100;

/**
 * Pushes recently created unread notifications that have not been pushed yet.
 *
 * Each row is claimed atomically by setting `pushedAt` (so concurrent API instances never double-send), then sent to every
 * subscription of its recipient with a generic payload. Failures never touch the notification; 404/410 from the push service
 * delete the dead subscription. Returns the number of notifications claimed.
 */
export async function dispatchPendingPushes(now = new Date()): Promise<number> {
  const pending = await prisma.notification.findMany({
    where: { pushedAt: null, readAt: null, createdAt: { gte: new Date(now.getTime() - PUSH_WINDOW_MS) } },
    orderBy: { createdAt: "asc" },
    take: BATCH_SIZE,
    select: { id: true, userId: true, type: true, metadata: true }
  });

  let claimed = 0;
  for (const notification of pending) {
    const claim = await prisma.notification.updateMany({
      where: { id: notification.id, pushedAt: null },
      data: { pushedAt: now }
    });
    if (claim.count === 0) continue;
    claimed += 1;

    try {
      await pushToUser(notification, now);
    } catch (error) {
      console.error("Push delivery failed", describeError(error));
    }
  }
  return claimed;
}

async function pushToUser(
  notification: { id: string; userId: string; type: Parameters<typeof pushBodyForType>[0]; metadata: unknown },
  now: Date
) {
  const subscriptions = await prisma.pushSubscription.findMany({ where: { userId: notification.userId } });
  if (subscriptions.length === 0) return;

  const unreadCount = await prisma.notification.count({ where: { userId: notification.userId, readAt: null } });
  const payload = {
    title: "FlowLedger",
    body: pushBodyForType(notification.type),
    tag: notification.id,
    data: {
      notificationId: notification.id,
      url: notificationTargetPath(notification.type, notification.metadata as Record<string, unknown> | null),
      unreadCount
    }
  };

  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await sendPush(subscription, payload);
        await prisma.pushSubscription.update({ where: { id: subscription.id }, data: { lastSuccessAt: now } });
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await prisma.pushSubscription.deleteMany({ where: { id: subscription.id } });
        } else {
          console.error("Push send failed", status ?? "no status");
        }
      }
    })
  );
}
