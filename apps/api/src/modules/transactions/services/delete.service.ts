import type { Prisma } from "@prisma/client";
import { isTradeType, TRADE_READ_ONLY_MESSAGE } from "@flowledger/shared";
import { badRequest, notFound } from "../../../utils/httpError.js";
import { SHARED_EXPENSE_RETRY_MESSAGE } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { keepingBankBalances } from "../../accounts/services/openingBalance.service.js";
import { financialSnapshot } from "../utils/transactionCorrection.js";
import { lowestShare, removeSharedExpense } from "../../shared-expenses/services/apply.service.js";
import { assertConfirmed, consequenceOf, isCancelled, mustKeep } from "../../shared-expenses/utils/corrections.js";

/**
 * Deletes a transaction owned by `userId` (404 otherwise) and nothing else of anyone else's, in one transaction.
 * A shared record's shares are cancelled first (see `removeSharedExpense`), or with `shares: "keep"` stay exactly as
 * they are, detached: the origin snapshot and date are written and `originTransactionDeletedAt` records when. Either
 * way a change that affects others, or keeping what they owe without the record, needs `confirm`
 * (409 `confirmation_required`). A settlement request that referenced the transaction keeps its status and gets
 * `linkedTransactionDeletedAt` set once. Runs Serializable so the snapshot is taken from the row being deleted
 * (a concurrent edit is a 409 "Please retry"). Only the deleter's notifications about the transaction are removed,
 * and a final `TransactionCorrection` row outlives the transaction.
 */
export async function deleteTransaction(
  userId: string,
  id: string,
  options: { shares?: "cancel" | "keep"; confirm?: string } = {}
) {
  await runSerializable(
    async (tx) => {
      const shared = await tx.sharedExpense.findFirst({
        where: { transactionId: id, ownerUserId: userId },
        include: { transaction: true, participants: { include: { settlementRequests: true } } }
      });
      if (shared) {
        if (options.shares === "keep") {
          const type = shared.transaction?.type ?? "expense";
          const rows = shared.participants.filter((row) => !isCancelled(row));
          // Keeping changes nothing for an invitation nobody accepted or paid, so that alone never asks. When it does
          // ask, the list is the one cancelling shows, so one confirmation answers both choices.
          if (rows.some((row) => mustKeep(row) && consequenceOf(row, null))) {
            assertConfirmed(
              rows.map((row) => consequenceOf(row, mustKeep(row) ? lowestShare(row, type) : null)),
              options.confirm
            );
          }
        } else {
          await removeSharedExpense(tx, userId, shared, { explicitDelete: true, confirm: options.confirm });
        }
      }
      await deleteTransactionInTx(tx, userId, id);
    },
    SHARED_EXPENSE_RETRY_MESSAGE,
    { retry: true }
  );
}

/**
 * The body of {@link deleteTransaction} for callers that already hold a Serializable transaction (the settlement
 * reversal approval removes consented transactions inside its own). Same semantics, scoped to `userId` (404 otherwise).
 */
export async function deleteTransactionInTx(tx: Prisma.TransactionClient, userId: string, id: string) {
  const existing = await tx.transaction.findFirst({
    where: { id, userId },
    include: { sharedExpense: { select: { id: true } }, account: { select: { type: true } } }
  });
  if (!existing) throw notFound("Transaction");
  // Deleting a trade would undo its cash and leave the units it moved.
  if (isTradeType(existing.type)) throw badRequest(TRADE_READ_ONLY_MESSAGE);

  if (existing.sharedExpense) {
    await tx.sharedExpense.update({
      where: { id: existing.sharedExpense.id },
      data: {
        originType: existing.type,
        originCurrency: existing.executionCurrency,
        originGroupId: existing.groupId,
        // A refund keeps the expense category it offsets: an expense category on an income is what marks it as one.
        originCategoryId: existing.expenseOffsetCategoryId ?? existing.categoryId,
        originDate: existing.date,
        // A refund is not income at all: it follows its offset category instead.
        originCardIncome:
          existing.type === "income" &&
          !existing.expenseOffsetCategoryId &&
          (existing.account?.type === "credit_card" || (!existing.accountId && Boolean(existing.fromDeletedCard || existing.creditCardKind))),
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
