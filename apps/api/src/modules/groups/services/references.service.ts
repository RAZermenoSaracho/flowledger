import { Prisma } from "@prisma/client";
import { conflict } from "../../../utils/httpError.js";
import { OTHER_USERS_CATEGORY_RECORDS_MESSAGE, OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import { mapSerializationConflict } from "../../../utils/serializationConflict.js";
import { prisma } from "../../../db/prisma.js";

/**
 * Throws a 409 (group text when `scope.groupId` is given, category text otherwise) when a record owned by a user other than `userId` references the group or any of
 * the category ids: a transaction (group, category or offset category), an imported transaction
 * category, or a settlement request category on the other party's side. The caller's own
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

  const [transaction, imported, settlement] = await Promise.all([
    tx.transaction.findFirst({
      where: { ...other, OR: transactionRefs },
      select: { id: true }
    }),
    tx.providerImportedTransaction.findFirst({
      where: { ...other, categoryId: { in: categoryIds } },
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
    })
  ]);

  if (transaction || imported || settlement) {
    throw conflict(groupId ? OTHER_USERS_GROUP_RECORDS_MESSAGE : OTHER_USERS_CATEGORY_RECORDS_MESSAGE);
  }
}

/**
 * Runs `work` in a Serializable transaction so a concurrent create of a referencing record cannot
 * slip past the reference check; a serialization failure becomes a 409 asking the caller to retry.
 */
export async function runGuardedDelete(work: (tx: Prisma.TransactionClient) => Promise<void>) {
  try {
    await prisma.$transaction(work, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });
  } catch (error) {
    throw mapSerializationConflict(
      error,
      "Records changed at the same time. Please retry"
    );
  }
}
