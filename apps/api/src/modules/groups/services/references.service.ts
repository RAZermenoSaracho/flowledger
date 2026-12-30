import { Prisma } from "@prisma/client";
import { conflict } from "../../../utils/httpError.js";
import { OTHER_USERS_CATEGORY_RECORDS_MESSAGE, OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { detachedOriginReferenceWhere } from "../../shared-expenses/utils/sharedExpenseOrigin.js";

/**
 * Throws a 409 (group text when `scope.groupId` is given, category text otherwise) when a record owned by a user other than `userId` references the group or any of
 * the category ids: a transaction (group, category or offset category), an imported transaction
 * category, a shared expense share's category, a settlement request category on the other party's side, or a detached shared expense
 * whose stored origin points at them and that is owned by, or shared with, another user. The caller's own
 * references are ignored.
 */
export async function assertNoOtherUserReferences(
  tx: Prisma.TransactionClient,
  userId: string,
  scope: { groupId?: string; categoryIds: string[] }
) {
  const { groupId, categoryIds } = scope;
  const other = { userId: { not: userId } };
  const transactionRefs: Prisma.TransactionWhereInput[] = [
    { categoryId: { in: categoryIds } },
    { expenseOffsetCategoryId: { in: categoryIds } }
  ];
  if (groupId) transactionRefs.push({ groupId });

  const [transaction, imported, share, settlement, detachedExpense] = await Promise.all([
    tx.transaction.findFirst({
      where: { ...other, OR: transactionRefs },
      select: { id: true }
    }),
    tx.providerImportedTransaction.findFirst({
      where: { ...other, categoryId: { in: categoryIds } },
      select: { id: true }
    }),
    tx.sharedExpenseParticipant.findFirst({
      where: { categoryId: { in: categoryIds }, userId: { not: userId } },
      select: { id: true }
    }),
    tx.settlementRequest.findFirst({
      where: {
        OR: [
          { debtorCategoryId: { in: categoryIds }, debtorUserId: { not: userId } },
          { creditorCategoryId: { in: categoryIds }, creditorUserId: { not: userId } }
        ]
      },
      select: { id: true }
    }),
    tx.sharedExpense.findFirst({
      where: {
        OR: [
          detachedOriginReferenceWhere({ ownerUserId: userId, groupId, categoryIds }),
          {
            ...detachedOriginReferenceWhere({ ownerUserId: userId, groupId, categoryIds }),
            ownerUserId: undefined,
            participants: { some: { userId: { not: userId } } }
          }
        ]
      },
      select: { id: true }
    })
  ]);

  if (transaction || imported || share || settlement || detachedExpense) {
    throw conflict(groupId ? OTHER_USERS_GROUP_RECORDS_MESSAGE : OTHER_USERS_CATEGORY_RECORDS_MESSAGE);
  }
}

/**
 * Runs `work` in a Serializable transaction so a concurrent create of a referencing record cannot
 * slip past the reference check; a serialization failure becomes a 409 asking the caller to retry.
 */
export function runGuardedDelete(work: (tx: Prisma.TransactionClient) => Promise<void>) {
  return runSerializable(work, "Records changed at the same time. Please retry");
}
