import type { Prisma } from "@prisma/client";
import { ACCOUNT_DELETE_CONFIRMATION_REQUIRED_MESSAGE } from "@flowledger/shared";
import { conflict, notFound } from "../../../utils/httpError.js";
import { runGuardedDelete } from "../../groups/services/references.service.js";

/**
 * Deletes an account owned by `userId`, throwing a 404 if it doesn't exist or belongs to someone else.
 * An account referenced by transactions (either leg of a transfer) or holdings is deleted only with `confirm`;
 * otherwise a 409 carries `details { transactionCount, holdingCount }`. The count and the delete share one
 * Serializable transaction, so a concurrent create cannot slip past the guard. Income and expense rows keep the
 * account's currency in `deletedAccountCurrency`, so their applied amount still counts. Income on a deleted credit card and
 * transfers into it are marked `fromDeletedCard`: they stay card credits and never become earned income (see `nonCardIncomeWhere`).
 */
export async function deleteAccount(userId: string, id: string, confirm = false) {
  await runGuardedDelete(async (tx) => {
    const existing = await tx.account.findFirst({ where: { id, userId }, select: { id: true, type: true, currency: true } });
    if (!existing) throw notFound("Account");

    if (!confirm) {
      const [transactionCount, holdingCount] = await Promise.all([
        tx.transaction.count({
          where: { OR: [{ accountId: existing.id }, { transferToAccountId: existing.id }] }
        }),
        tx.holding.count({ where: { accountId: existing.id } })
      ]);
      if (transactionCount > 0 || holdingCount > 0) {
        throw conflict(ACCOUNT_DELETE_CONFIRMATION_REQUIRED_MESSAGE, { transactionCount, holdingCount });
      }
    }

    // Once unlinked, a row must say for itself what only its account said: the applied amount's currency and card-ness.
    const isCard = existing.type === "credit_card";
    const kept = { deletedAccountCurrency: existing.currency };
    const card = { ...kept, fromDeletedCard: true };
    const own = { userId, accountId: existing.id };
    const marks: [Prisma.TransactionWhereInput, Prisma.TransactionUpdateManyMutationInput][] = isCard
      ? [
          [{ ...own, type: "income" }, card],
          [{ ...own, type: { notIn: ["income", "transfer"] } }, kept],
          [{ userId, transferToAccountId: existing.id, type: "transfer" }, card]
        ]
      : // A former card's left-over kinds would wrongly make its income a card credit.
        [[{ ...own, type: { not: "transfer" } }, { ...kept, creditCardKind: null }]];

    for (const [where, data] of marks) {
      // A pending settlement reversal reads a changed `updatedAt` as a user edit, so settlement rows keep theirs (one by one).
      const settlementRows = await tx.transaction.findMany({
        where: { ...where, OR: [{ debtorSettlementRequest: { isNot: null } }, { creditorSettlementRequest: { isNot: null } }] },
        select: { id: true, updatedAt: true }
      });
      for (const { id, updatedAt } of settlementRows) {
        await tx.transaction.update({ where: { id }, data: { ...data, updatedAt } });
      }
      await tx.transaction.updateMany({
        where: { ...where, debtorSettlementRequest: { is: null }, creditorSettlementRequest: { is: null } },
        data
      });
    }

    await tx.account.delete({ where: { id: existing.id } });
  });
}
