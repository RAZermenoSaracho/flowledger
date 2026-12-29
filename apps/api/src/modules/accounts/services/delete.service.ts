import { ACCOUNT_DELETE_CONFIRMATION_REQUIRED_MESSAGE } from "@flowledger/shared";
import { conflict, notFound } from "../../../utils/httpError.js";
import { runGuardedDelete } from "../../groups/services/references.service.js";

/**
 * Deletes an account owned by `userId`, throwing a 404 if it doesn't exist or belongs to someone else.
 * An account referenced by transactions (either leg of a transfer) or holdings is deleted only with `confirm`;
 * otherwise a 409 carries `details { transactionCount, holdingCount }`. The count and the delete share one
 * Serializable transaction, so a concurrent create cannot slip past the guard. Income on a deleted credit card keeps a
 * `creditCardKind` (`other` when it had none), so it never becomes earned income (see `nonCardIncomeWhere`).
 */
export async function deleteAccount(userId: string, id: string, confirm = false) {
  await runGuardedDelete(async (tx) => {
    const existing = await tx.account.findFirst({ where: { id, userId }, select: { id: true, type: true } });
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

    // Once unlinked, a kind is the only trace that income was a card credit. Clear kinds left over from a former card type.
    const isCard = existing.type === "credit_card";
    await tx.transaction.updateMany({
      where: { userId, accountId: existing.id, type: "income", creditCardKind: isCard ? null : { not: null } },
      data: { creditCardKind: isCard ? "other" : null }
    });

    await tx.account.delete({ where: { id: existing.id } });
  });
}
