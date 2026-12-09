import { prisma } from "../../../db/prisma.js";
import { publicUserSelect, userLabel } from "../../users/utils/publicUser.js";
import { SENDER_PLACEHOLDER } from "../utils/senderPlaceholder.js";

/**
 * Replaces {@link SENDER_PLACEHOLDER} in each row's `message` with the sender's current label, loading all senders in one
 * query. Rows without a placeholder keep their stored message unchanged; a deleted sender renders as "Someone".
 * Strips `senderUserId` from the result so the response shape is unchanged.
 */
export async function renderSenderLabels<T extends { message: string; senderUserId: string | null }>(rows: T[]) {
  const ids = [...new Set(rows.flatMap((row) => (row.senderUserId ? [row.senderUserId] : [])))];
  const senders = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: publicUserSelect }) : [];
  const labels = new Map(senders.map((sender) => [sender.id, userLabel(sender)]));
  return rows.map(({ senderUserId, ...row }) => {
    const label = (senderUserId && labels.get(senderUserId)) || "Someone";
    return { ...row, message: row.message.replaceAll(SENDER_PLACEHOLDER, () => label) };
  });
}

/** Fetches a user's 50 most recent notifications, newest first, with sender labels rendered at read time. */
export async function listNotifications(userId: string) {
  const rows = await prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50
  });
  return renderSenderLabels(rows);
}

/** Counts a user's notifications that have not yet been read. */
export async function countUnreadNotifications(userId: string) {
  return prisma.notification.count({
    where: { userId, readAt: null }
  });
}
