import { notFound } from "../../../utils/httpError.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { SHARED_EXPENSE_RETRY_MESSAGE } from "../utils/sharedExpenseOrigin.js";
import { removeSharedExpense } from "./apply.service.js";

/**
 * Deletes a shared expense for its owner regardless of accepted, partially or fully paid shares or settlements, notifying
 * every participant. The cascade removes only participants and settlement requests; no Transaction or TransactionRelation
 * of any user is touched. Throws 404 for anyone but the owner and 409 on a concurrent change.
 */
export async function deleteSharedExpense(userId: string, sharedExpenseId: string) {
  await runSerializable(async (tx) => {
    const existing = await tx.sharedExpense.findFirst({
      where: { id: sharedExpenseId, ownerUserId: userId },
      include: { participants: { include: { settlementRequests: true } } }
    });
    if (!existing) throw notFound("Shared expense");
    await removeSharedExpense(tx, userId, existing, { explicitDelete: true });
  }, SHARED_EXPENSE_RETRY_MESSAGE, { retry: true });
}
