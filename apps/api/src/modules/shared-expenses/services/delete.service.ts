import { notFound } from "../../../utils/httpError.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { SHARED_EXPENSE_RETRY_MESSAGE } from "../utils/sharedExpenseOrigin.js";
import { removeSharedExpense } from "./apply.service.js";

/**
 * Deletes a shared expense for its owner: accepted or paid shares are cancelled and the expense kept as `cancelled`
 * (see `removeSharedExpense`), otherwise it is removed. No Transaction of any user is touched. Throws 404 for anyone
 * but the owner, 409 `confirmation_required` until `confirm` carries the consequences' hash, and 409 on a concurrent change.
 */
export async function deleteSharedExpense(userId: string, sharedExpenseId: string, confirm?: string) {
  await runSerializable(async (tx) => {
    const existing = await tx.sharedExpense.findFirst({
      where: { id: sharedExpenseId, ownerUserId: userId },
      include: { transaction: true, participants: { include: { settlementRequests: true } } }
    });
    if (!existing) throw notFound("Shared expense");
    await removeSharedExpense(tx, userId, existing, { explicitDelete: true, confirm });
  }, SHARED_EXPENSE_RETRY_MESSAGE, { retry: true });
}
