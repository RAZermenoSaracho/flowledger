import { notFound } from "../../../utils/httpError.js";
import { removeSharedExpense } from "./apply.service.js";
import { SHARED_EXPENSE_RETRY_MESSAGE } from "../utils/sharedExpenseOrigin.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { assertNoSettlementActivity } from "../utils/shareGuards.js";

/** Deletes a shared expense (and the owner's notifications about it), notifying its participants, throwing 404 if not owned by `userId` and 409 while any other participant accepted, paid or has a pending/approved settlement. */
export async function deleteSharedExpense(userId: string, sharedExpenseId: string) {
  await runSerializable(async (tx) => {
    const existing = await tx.sharedExpense.findFirst({
      where: { id: sharedExpenseId, ownerUserId: userId },
      include: { participants: { include: { settlementRequests: true } } }
    });
    if (!existing) throw notFound("Shared expense");
    assertNoSettlementActivity(existing.participants, "delete the shared expense", "sharedExpense");
    await removeSharedExpense(tx, userId, existing);
  }, SHARED_EXPENSE_RETRY_MESSAGE);
}
