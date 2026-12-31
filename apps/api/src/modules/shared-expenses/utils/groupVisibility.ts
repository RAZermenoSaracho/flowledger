import { prisma } from "../../../db/prisma.js";

type Visit = (node: Record<string, unknown>) => void;

function walk(value: unknown, visit: Visit) {
  if (Array.isArray(value)) return value.forEach((item) => walk(item, visit));
  if (value === null || typeof value !== "object" || typeof (value as { toJSON?: unknown }).toJSON === "function") return;
  visit(value as Record<string, unknown>);
  Object.values(value).forEach((nested) => walk(nested, visit));
}

const sharedExpenseNode = (node: Record<string, unknown>) =>
  typeof node.ownerUserId === "string" && ("transaction" in node || "originGroupId" in node) ? node : null;

/** Drops the owner's category ids from a non-owner's view; only a Group category is shared with participants. */
function stripOwnerCategories(node: Record<string, unknown>) {
  const transaction = node.transaction as Record<string, unknown> | null | undefined;
  if (transaction) {
    delete transaction.categoryId;
    delete transaction.expenseOffsetCategoryId;
  } else node.originCategoryId = null;
}

const groupIdOf = (node: Record<string, unknown>) => {
  const transaction = node.transaction as Record<string, unknown> | null | undefined;
  const groupId = transaction ? transaction.groupId : node.originGroupId;
  return typeof groupId === "string" ? groupId : null;
};

/**
 * Post-processes shared expenses inside `value` (mutating it) for `viewerUserId`. Every shared expense gets
 * `originTransactionDeleted`. For one the viewer does not own and whose Group the viewer is not a member of, the Group
 * is hidden: `transaction.groupId` when attached, else the snapshot `originGroupId` and `originCategoryId`. A non-owner
 * also never receives the owner's category ids unless the expense belongs to a Group the viewer can see; every
 * attached transaction says `isRefund` instead, which decides the category type a participant files the share under.
 * Pass freshly loaded result objects only.
 */
export async function redactGroupForNonMembers<T>(viewerUserId: string, value: T): Promise<T> {
  const groupIds = new Set<string>();
  walk(value, (node) => {
    if (!sharedExpenseNode(node)) return;
    if ("transactionId" in node) node.originTransactionDeleted = node.transactionId === null;
    const groupId = groupIdOf(node);
    if (groupId && node.ownerUserId !== viewerUserId) groupIds.add(groupId);
  });

  const memberships = groupIds.size
    ? await prisma.groupMember.findMany({
        where: { userId: viewerUserId, groupId: { in: [...groupIds] } },
        select: { groupId: true }
      })
    : [];
  const memberOf = new Set(memberships.map((membership) => membership.groupId));
  walk(value, (node) => {
    if (!sharedExpenseNode(node)) return;
    const transaction = node.transaction as Record<string, unknown> | null | undefined;
    if (transaction) transaction.isRefund = Boolean(transaction.expenseOffsetCategoryId);
    if (node.ownerUserId === viewerUserId) return;
    const groupId = groupIdOf(node);
    if (groupId && memberOf.has(groupId)) return;
    stripOwnerCategories(node);
    if (!groupId) return;
    if (node.transaction) (node.transaction as Record<string, unknown>).groupId = null;
    else {
      node.originGroupId = null;
      node.originCategoryId = null;
    }
  });
  return value;
}
