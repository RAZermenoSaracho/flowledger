import { conflict, notFound } from "../../../utils/httpError.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { createNotifications } from "../../notifications/services/create.service.js";
import { moneyText } from "../../notifications/utils/moneyText.js";
import { sharedExpenseOrigin, SHARED_EXPENSE_RETRY_MESSAGE } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { publicUserSelect, publicizeUsers, userLabel } from "../../users/utils/publicUser.js";
import { balanceDebt, participantStatus } from "../utils/debtCalculations.js";
import { debtInclude, publicTransactionSelect } from "../utils/debtInclude.js";
import { appliedSettlementWhere, isAppliedSettlement } from "../utils/settlementApplied.js";
import { withDebtSettlementDeletionFlags } from "../utils/settlementDeletion.js";
import { withSettlementPrivacy } from "../utils/settlementPrivacy.js";

/**
 * Deletes an applied settlement for its creditor and reverses its effect on the debt: `paidAmount` is decremented, the
 * participant status recomputed, a `settled` shared expense reopened and the debtor notified (`shared_expense_updated`).
 * It never creates, changes or deletes a Transaction or TransactionRelation; settlement transactions stay as ordinary ones.
 *
 * 404 for anyone but the creditor or a missing/already-deleted row; 409 for a request that never moved `paidAmount` (a
 * pending/rejected request, or a legacy approved row created by the old pending-flip), when its amount exceeds `paidAmount`,
 * and for any concurrent change.
 * @returns the updated debt with its remaining settlement requests.
 */
export async function deleteSettlement(userId: string, settlementRequestId: string) {
  const debt = await runSerializable(async (tx) => {
    const request = await tx.settlementRequest.findFirst({
      where: { id: settlementRequestId, creditorUserId: userId },
      include: {
        creditor: { select: publicUserSelect },
        sharedExpenseParticipant: {
          include: { sharedExpense: { include: { transaction: { select: publicTransactionSelect } } } }
        }
      }
    });
    if (!request) throw notFound("Settlement request");
    if (!isAppliedSettlement(request)) {
      throw conflict(
        request.status === "approved"
          ? "This settlement was never applied to the debt, so there is nothing to undo"
          : "Only an applied settlement can be deleted"
      );
    }

    const participant = request.sharedExpenseParticipant;
    if (request.amount.gt(participant.paidAmount)) {
      throw conflict("The settlement amount exceeds what is recorded as paid on this debt, so it cannot be deleted");
    }

    const deleted = await tx.settlementRequest.deleteMany({
      where: { id: request.id, creditorUserId: userId, ...appliedSettlementWhere }
    });
    if (deleted.count !== 1) throw conflict(SHARED_EXPENSE_RETRY_MESSAGE);

    const paidAmount = participant.paidAmount.minus(request.amount);
    const paidClaim = await tx.sharedExpenseParticipant.updateMany({
      where: { id: participant.id, paidAmount: participant.paidAmount },
      data: { paidAmount, status: participantStatus(participant.shareAmount, paidAmount) }
    });
    if (paidClaim.count !== 1) throw conflict(SHARED_EXPENSE_RETRY_MESSAGE);
    await tx.sharedExpense.updateMany({
      where: { id: participant.sharedExpenseId, status: "settled" },
      data: { status: "open" }
    });

    const { groupId } = sharedExpenseOrigin(participant.sharedExpense);
    await createNotifications(tx, [
      {
        userId: request.debtorUserId,
        senderUserId: userId,
        type: "shared_expense_updated",
        title: "Settlement deleted",
        message: `${userLabel(request.creditor)} deleted your ${moneyText(request.amount, participant.currency)} settlement for ${participant.sharedExpense.title}. The amount is owed again; your transactions are unchanged.`,
        metadata: {
          sharedExpenseId: participant.sharedExpenseId,
          participantId: participant.id,
          ...(groupId ? { groupId } : {})
        }
      }
    ]);

    return tx.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: participant.id }, include: debtInclude });
  }, SHARED_EXPENSE_RETRY_MESSAGE);

  return withSettlementPrivacy(publicizeUsers({ debt: balanceDebt(withDebtSettlementDeletionFlags(debt)) }), userId);
}
