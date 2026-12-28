import { conflict, notFound } from "../../../utils/httpError.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { SHARED_EXPENSE_RETRY_MESSAGE } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { publicizeUsers } from "../../users/utils/publicUser.js";
import { balanceDebt } from "../utils/debtCalculations.js";
import { debtInclude } from "../utils/debtInclude.js";
import { withDebtSettlementDeletionFlags } from "../utils/settlementDeletion.js";
import { projectDebtForViewer } from "../utils/settlementPrivacy.js";

/**
 * Hides a settled, rejected, withdrawn or reversed settlement from the caller's own history. Only the caller's `hiddenBy*At` column
 * changes (the side is derived from the row, never from input); the debt, `paidAmount`, transactions, relations, balances and
 * the counterparty's view are untouched and nobody is notified. Idempotent: hiding again changes nothing.
 *
 * 404 for a non-party or missing row; 409 for a pending request (decide it instead) and while a reversal attempt is open.
 * @returns the debt as the caller now sees it.
 */
export async function hideSettlement(userId: string, settlementRequestId: string) {
  const debt = await runSerializable(async (tx) => {
    const request = await tx.settlementRequest.findFirst({
      where: { id: settlementRequestId, OR: [{ debtorUserId: userId }, { creditorUserId: userId }] },
      select: { id: true, status: true, debtorUserId: true, sharedExpenseParticipantId: true, hiddenByDebtorAt: true, hiddenByCreditorAt: true }
    });
    if (!request) throw notFound("Settlement request");
    if (request.status === "pending") throw conflict("A pending settlement request cannot be hidden; approve or reject it first");
    if (await tx.settlementReversal.count({ where: { settlementRequestId: request.id, status: "requested" } })) {
      throw conflict("A reversal of this settlement is pending; resolve it before hiding the settlement");
    }

    const debtor = request.debtorUserId === userId;
    const alreadyHidden = debtor ? request.hiddenByDebtorAt : request.hiddenByCreditorAt;
    if (!alreadyHidden) {
      await tx.settlementRequest.updateMany({
        where: debtor ? { id: request.id, hiddenByDebtorAt: null } : { id: request.id, hiddenByCreditorAt: null },
        data: debtor ? { hiddenByDebtorAt: new Date() } : { hiddenByCreditorAt: new Date() }
      });
    }
    return tx.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: request.sharedExpenseParticipantId }, include: debtInclude });
  }, SHARED_EXPENSE_RETRY_MESSAGE);

  return projectDebtForViewer(publicizeUsers({ debt: balanceDebt(withDebtSettlementDeletionFlags(debt)) }), userId);
}
