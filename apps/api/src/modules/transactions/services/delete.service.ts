import type { Prisma } from "@prisma/client";
import { notFound } from "../../../utils/httpError.js";
import { SHARED_EXPENSE_RETRY_MESSAGE } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { keepingBankBalances } from "../../accounts/services/openingBalance.service.js";
import { financialSnapshot } from "../utils/transactionCorrection.js";

/**
 * Deletes a transaction owned by `userId` (404 otherwise) and nothing else of anyone else's, in one transaction.
 * A linked shared expense survives: its origin snapshot is written and the database detaches it (`SetNull`),
 * keeping every share, payment and settlement, and `originTransactionDeletedAt` records when. A settlement
 * request that referenced the transaction keeps its status and gets `linkedTransactionDeletedAt` set once.
 * Runs Serializable so the snapshot is taken from the row being deleted (a concurrent edit is a 409 "Please
 * retry"). Only the deleter's notifications about the transaction are removed, and a final
 * `TransactionCorrection` row outlives the transaction.
 */
export async function deleteTransaction(userId: string, id: string) {
  await runSerializable((tx) => deleteTransactionInTx(tx, userId, id), SHARED_EXPENSE_RETRY_MESSAGE, { retry: true });
}

/**
 * The body of {@link deleteTransaction} for callers that already hold a Serializable transaction (the settlement
 * reversal approval removes consented transactions inside its own). Same semantics, scoped to `userId` (404 otherwise).
 */
export async function deleteTransactionInTx(tx: Prisma.TransactionClient, userId: string, id: string) {
  const existing = await tx.transaction.findFirst({
    where: { id, userId },
    include: { sharedExpense: { select: { id: true } } }
  });
  if (!existing) throw notFound("Transaction");

  if (existing.sharedExpense) {
    await tx.sharedExpense.update({
      where: { id: existing.sharedExpense.id },
      data: {
        originType: existing.type,
        originCurrency: existing.executionCurrency,
        originGroupId: existing.groupId,
        originCategoryId: existing.categoryId,
        originTransactionDeletedAt: new Date()
      }
    });
  }

  await tx.settlementRequest.updateMany({
    where: { OR: [{ debtorTransactionId: id }, { creditorTransactionId: id }], linkedTransactionDeletedAt: null },
    data: { linkedTransactionDeletedAt: new Date() }
  });

  await tx.notification.deleteMany({
    where: { userId, metadata: { path: ["transactionId"], equals: existing.id } }
  });

  await tx.transactionCorrection.create({
    data: {
      transactionId: existing.id,
      userId,
      action: "delete",
      previous: financialSnapshot(existing)
    }
  });

  await keepingBankBalances(tx, userId, [existing.id], "transaction_delete", () =>
    tx.transaction.delete({ where: { id: existing.id } })
  );
}
