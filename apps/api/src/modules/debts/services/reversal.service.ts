import type { ApproveSettlementReversalInput, RequestSettlementReversalInput, SettlementReversalsQuery } from "@flowledger/shared";
import { SENDER_PLACEHOLDER } from "../../notifications/utils/senderPlaceholder.js";
import { Prisma } from "@prisma/client";
import { prisma } from "../../../db/prisma.js";
import { conflict, notFound } from "../../../utils/httpError.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { createNotifications } from "../../notifications/services/create.service.js";
import { moneyText } from "../../notifications/utils/moneyText.js";
import { sharedExpenseOrigin, SHARED_EXPENSE_RETRY_MESSAGE } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { deleteTransactionInTx } from "../../transactions/services/delete.service.js";
import { publicUserSelect, publicizeUsers } from "../../users/utils/publicUser.js";
import { balanceDebt, participantStatus } from "../utils/debtCalculations.js";
import { debtInclude } from "../utils/debtInclude.js";
import { reversalOutcomeText } from "../utils/reversalText.js";
import { projectReversalForViewer, reversalInclude } from "../utils/reversalPrivacy.js";
import { appliedSettlementWhere, isAppliedSettlement } from "../utils/settlementApplied.js";
import { withDebtSettlementDeletionFlags } from "../utils/settlementDeletion.js";
import { projectDebtForViewer } from "../utils/settlementPrivacy.js";
import { verifyReversalTransaction } from "./reversalVerification.service.js";

const REVERSALS_PAGE_SIZE = 50;

const requestInclude = {
  debtor: { select: publicUserSelect },
  creditor: { select: publicUserSelect },
  sharedExpenseParticipant: {
    include: { sharedExpense: { include: { transaction: { select: { type: true, executionCurrency: true, groupId: true, categoryId: true } } } } }
  }
} satisfies Prisma.SettlementRequestInclude;

type Tx = Prisma.TransactionClient;

function notificationMetadata(
  participant: { id: string; sharedExpenseId: string; sharedExpense: Parameters<typeof sharedExpenseOrigin>[0] },
  reversalId: string
) {
  const { groupId } = sharedExpenseOrigin(participant.sharedExpense);
  return {
    sharedExpenseId: participant.sharedExpenseId,
    participantId: participant.id,
    reversalId,
    ...(groupId ? { groupId } : {})
  };
}

/**
 * Asks the counterparty to reverse an applied settlement the caller is a party of. Nothing financial changes until approval:
 * the only writes are the attempt row (with the requester's consent and the version of their own transaction they agreed to remove),
 * clearing both parties' hide flags so the decision is visible, and a notification. 404 for a non-party; 409 when the settlement
 * is not applied, when its amount exceeds what is recorded as paid, or when an attempt is already open (unique `openSlot`).
 */
export async function requestSettlementReversal(userId: string, settlementRequestId: string, input: RequestSettlementReversalInput) {
  try {
    const created = await runSerializable(async (tx) => {
      const request = await tx.settlementRequest.findFirst({
        where: { id: settlementRequestId, OR: [{ debtorUserId: userId }, { creditorUserId: userId }] },
        include: requestInclude
      });
      if (!request) throw notFound("Settlement request");
      if (!isAppliedSettlement(request)) throw conflict("Only an applied settlement can be reversed");
      const participant = request.sharedExpenseParticipant;
      if (request.amount.gt(participant.paidAmount)) {
        throw conflict("The settlement amount exceeds what is recorded as paid on this debt, so it cannot be reversed");
      }

      const requesterIsDebtor = request.debtorUserId === userId;
      const ownTransactionId = requesterIsDebtor ? request.debtorTransactionId : request.creditorTransactionId;
      const ownTransaction = input.removeMyTransaction && ownTransactionId
        ? await tx.transaction.findFirst({ where: { id: ownTransactionId, userId }, select: { updatedAt: true } })
        : null;
      const consent = { removes: Boolean(ownTransaction), updatedAt: ownTransaction?.updatedAt ?? null };

      const counterpartyUserId = requesterIsDebtor ? request.creditorUserId : request.debtorUserId;
      const reversal = await tx.settlementReversal.create({
        data: {
          settlementRequestId: request.id,
          openSlot: request.id,
          requestedByUserId: userId,
          counterpartyUserId,
          requesterIsDebtor,
          ...(requesterIsDebtor
            ? { debtorRemovesTransaction: consent.removes, debtorConsentTxUpdatedAt: consent.updatedAt }
            : { creditorRemovesTransaction: consent.removes, creditorConsentTxUpdatedAt: consent.updatedAt }),
          amount: request.amount,
          currency: participant.currency,
          sharedExpenseId: participant.sharedExpenseId,
          sharedExpenseTitle: participant.sharedExpense.title
        },
        include: reversalInclude
      });
      await tx.settlementRequest.updateMany({ where: { id: request.id }, data: { hiddenByDebtorAt: null, hiddenByCreditorAt: null } });

      const requester = requesterIsDebtor ? request.debtor : request.creditor;
      await createNotifications(tx, [
        {
          userId: counterpartyUserId,
          senderUserId: userId,
          type: "settlement_reversal_requested",
          title: "Settlement reversal requested",
          message: `${SENDER_PLACEHOLDER} asked to reverse the ${moneyText(request.amount, participant.currency)} settlement for ${participant.sharedExpense.title}. Nothing changes until you approve.`,
          metadata: notificationMetadata(participant, reversal.id),
          dedupeKey: `settlement_reversal:${reversal.id}:requested`
        }
      ]);
      return reversal;
    }, SHARED_EXPENSE_RETRY_MESSAGE);
    return { reversal: projectReversalForViewer(created, userId) };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw conflict("A reversal is already pending");
    throw error;
  }
}

/** Shared by reject (counterparty) and cancel (requester): closes one open attempt, leaving the settlement approved, and notifies the other party. */
async function closeOpenReversal(userId: string, reversalId: string, action: "rejected" | "cancelled") {
  const reversal = await runSerializable(async (tx) => {
    const roleWhere = action === "rejected" ? { counterpartyUserId: userId } : { requestedByUserId: userId };
    const attempt = await tx.settlementReversal.findFirst({
      where: { id: reversalId, ...roleWhere },
      include: { ...reversalInclude, settlementRequest: { include: { sharedExpenseParticipant: { include: { sharedExpense: true } } } } }
    });
    if (!attempt) throw notFound("Settlement reversal");
    const claim = await tx.settlementReversal.updateMany({
      where: { id: attempt.id, status: "requested", ...roleWhere },
      data: { status: action, resolvedAt: new Date(), resolvedByUserId: userId, openSlot: null }
    });
    if (claim.count !== 1) throw conflict(`This reversal was already ${attempt.status === "requested" ? "resolved" : attempt.status}`);

    const actor = action === "rejected" ? attempt.counterparty : attempt.requestedBy;
    const otherUserId = action === "rejected" ? attempt.requestedByUserId : attempt.counterpartyUserId;
    const participant = attempt.settlementRequest?.sharedExpenseParticipant;
    await createNotifications(tx, [
      {
        userId: otherUserId,
        senderUserId: userId,
        type: action === "rejected" ? "settlement_reversal_rejected" : "settlement_reversal_cancelled",
        title: action === "rejected" ? "Settlement reversal rejected" : "Settlement reversal cancelled",
        message: `${SENDER_PLACEHOLDER} ${action === "rejected" ? "rejected your request to reverse" : "cancelled their request to reverse"} the ${moneyText(attempt.amount, attempt.currency)} settlement for ${attempt.sharedExpenseTitle}. Nothing changed.`,
        metadata: participant ? notificationMetadata(participant, attempt.id) : { reversalId: attempt.id },
        dedupeKey: `settlement_reversal:${attempt.id}:${action}`
      }
    ]);
    return tx.settlementReversal.findUniqueOrThrow({ where: { id: attempt.id }, include: reversalInclude });
  }, SHARED_EXPENSE_RETRY_MESSAGE);
  return { reversal: projectReversalForViewer(reversal, userId) };
}

/** The counterparty rejects an open reversal attempt; 404 for anyone else, 409 once resolved. */
export function rejectSettlementReversal(userId: string, reversalId: string) {
  return closeOpenReversal(userId, reversalId, "rejected");
}

/** The requester cancels their own open reversal attempt; 404 for anyone else, 409 once resolved. */
export function cancelSettlementReversal(userId: string, reversalId: string) {
  return closeOpenReversal(userId, reversalId, "cancelled");
}

/**
 * The counterparty approves an open reversal attempt, in one Serializable transaction: claim the attempt, mark the settlement
 * `reversed`, lower `paidAmount` (recomputing the share status), reopen a settled expense, verify BOTH sides' own settlement
 * transactions and then delete only those verified and consented, record per-side outcomes, and notify the requester.
 * Any failure rolls everything back. 404 for anyone but the counterparty; 409 when not open or on any concurrent change.
 * @returns the attempt as the caller sees it (including the outcome of their own transaction) and the restored debt.
 */
export async function approveSettlementReversal(userId: string, reversalId: string, input: ApproveSettlementReversalInput) {
  const result = await runSerializable(async (tx) => {
    const attempt = await tx.settlementReversal.findFirst({ where: { id: reversalId, counterpartyUserId: userId }, include: reversalInclude });
    if (!attempt) throw notFound("Settlement reversal");
    if (attempt.status !== "requested" || !attempt.settlementRequestId) throw conflict("This reversal is no longer pending");

    const counterpartyIsDebtor = !attempt.requesterIsDebtor;
    const consentAt = input.removeMyTransaction && input.ownTransactionUpdatedAt ? new Date(input.ownTransactionUpdatedAt) : null;
    const claim = await tx.settlementReversal.updateMany({
      where: { id: attempt.id, status: "requested", counterpartyUserId: userId },
      data: {
        status: "approved",
        resolvedAt: new Date(),
        resolvedByUserId: userId,
        openSlot: null,
        ...(counterpartyIsDebtor
          ? { debtorRemovesTransaction: input.removeMyTransaction, debtorConsentTxUpdatedAt: consentAt }
          : { creditorRemovesTransaction: input.removeMyTransaction, creditorConsentTxUpdatedAt: consentAt })
      }
    });
    if (claim.count !== 1) throw conflict(SHARED_EXPENSE_RETRY_MESSAGE);

    const settlementClaim = await tx.settlementRequest.updateMany({
      where: { id: attempt.settlementRequestId, ...appliedSettlementWhere },
      data: { status: "reversed" }
    });
    if (settlementClaim.count !== 1) throw conflict(SHARED_EXPENSE_RETRY_MESSAGE);

    const request = await tx.settlementRequest.findUniqueOrThrow({
      where: { id: attempt.settlementRequestId },
      include: { sharedExpenseParticipant: { include: { sharedExpense: { include: { transaction: { select: { type: true, executionCurrency: true, groupId: true, categoryId: true } } } } } } }
    });
    const participant = request.sharedExpenseParticipant;
    if (request.amount.gt(participant.paidAmount)) {
      throw conflict("The settlement amount exceeds what is recorded as paid on this debt, so it cannot be reversed");
    }
    const paidAmount = participant.paidAmount.minus(request.amount);
    const paidClaim = await tx.sharedExpenseParticipant.updateMany({
      where: { id: participant.id, paidAmount: participant.paidAmount },
      data: { paidAmount, status: participantStatus(participant.shareAmount, paidAmount) }
    });
    if (paidClaim.count !== 1) throw conflict(SHARED_EXPENSE_RETRY_MESSAGE);
    await tx.sharedExpense.updateMany({ where: { id: participant.sharedExpenseId, status: "settled" }, data: { status: "open" } });

    const fresh = await tx.settlementReversal.findUniqueOrThrow({ where: { id: attempt.id } });
    const debtor = await verifyReversalTransaction(tx, request, "debtor", {
      consented: fresh.debtorRemovesTransaction,
      consentTxUpdatedAt: fresh.debtorConsentTxUpdatedAt
    });
    const creditor = await verifyReversalTransaction(tx, request, "creditor", {
      consented: fresh.creditorRemovesTransaction,
      consentTxUpdatedAt: fresh.creditorConsentTxUpdatedAt
    });
    if (debtor.outcome === "removed") await deleteTransactionInTx(tx, request.debtorUserId, debtor.transactionId!);
    if (creditor.outcome === "removed") await deleteTransactionInTx(tx, request.creditorUserId, creditor.transactionId!);

    const resolved = await tx.settlementReversal.update({
      where: { id: attempt.id },
      data: {
        debtorOutcome: debtor.outcome,
        creditorOutcome: creditor.outcome,
        debtorKeepReason: debtor.keepReason,
        creditorKeepReason: creditor.keepReason,
        removedDebtorTransactionId: debtor.outcome === "removed" ? debtor.transactionId : null,
        removedCreditorTransactionId: creditor.outcome === "removed" ? creditor.transactionId : null
      },
      include: reversalInclude
    });

    const requesterSide = attempt.requesterIsDebtor ? debtor : creditor;
    await createNotifications(tx, [
      {
        userId: attempt.requestedByUserId,
        senderUserId: userId,
        type: "settlement_reversal_approved",
        title: "Settlement reversal approved",
        message: `${SENDER_PLACEHOLDER} approved reversing the ${moneyText(attempt.amount, attempt.currency)} settlement for ${attempt.sharedExpenseTitle}. The amount is owed again. ${reversalOutcomeText(requesterSide.outcome, requesterSide.keepReason)}`.trim(),
        metadata: notificationMetadata(participant, attempt.id),
        dedupeKey: `settlement_reversal:${attempt.id}:approved`
      }
    ]);
    const debt = await tx.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: participant.id }, include: debtInclude });
    return { resolved, debt };
  }, SHARED_EXPENSE_RETRY_MESSAGE);

  const own = projectReversalForViewer(result.resolved, userId);
  return {
    reversal: own,
    message: reversalOutcomeText(own.ownOutcome, own.ownKeepReason),
    debt: (await projectDebtForViewer(publicizeUsers({ debt: balanceDebt(withDebtSettlementDeletionFlags(result.debt)) }), userId)).debt
  };
}

/** Lists the caller's reversal attempts across expenses (including those whose settlement is gone), newest first, 50 per page. Scoped by party, so a stranger gets nothing. */
export async function listSettlementReversals(userId: string, query: Partial<SettlementReversalsQuery>) {
  const where: Prisma.SettlementReversalWhereInput = {
    OR: [{ requestedByUserId: userId }, { counterpartyUserId: userId }],
    ...(query.status ? { status: query.status } : {})
  };
  const page = Number(query.page ?? 1);
  const [rows, total] = await Promise.all([
    prisma.settlementReversal.findMany({ where, include: reversalInclude, orderBy: { createdAt: "desc" }, skip: (page - 1) * REVERSALS_PAGE_SIZE, take: REVERSALS_PAGE_SIZE }),
    prisma.settlementReversal.count({ where })
  ]);
  return { reversals: rows.map((row) => projectReversalForViewer(row, userId)), total, page, pageSize: REVERSALS_PAGE_SIZE };
}

/**
 * Closes every open reversal attempt on the settlements of `sharedExpenseId` as `voided` (system-resolved, no actor,
 * `openSlot` cleared) so none is left open when the expense cascade detaches the evidence. Runs inside the delete transaction.
 */
export async function voidOpenReversals(tx: Tx, sharedExpenseId: string) {
  await tx.settlementReversal.updateMany({
    where: { status: "requested", settlementRequest: { sharedExpenseParticipant: { sharedExpenseId } } },
    data: { status: "voided", resolvedAt: new Date(), openSlot: null }
  });
}
