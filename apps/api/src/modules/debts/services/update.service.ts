import type { DirectSettlementInput } from "@flowledger/shared";
import type { Prisma } from "@prisma/client";
import { SENDER_PLACEHOLDER } from "../../notifications/utils/senderPlaceholder.js";
import { prisma } from "../../../db/prisma.js";
import { HttpError, conflict, notFound } from "../../../utils/httpError.js";
import { runSerializable } from "../../../utils/serializableTransaction.js";
import { createNotifications } from "../../notifications/services/create.service.js";
import { moneyText } from "../../notifications/utils/moneyText.js";
import { balanceDebt, debtOutstanding } from "../utils/debtCalculations.js";
import { appendCorrection } from "../../shared-expenses/utils/corrections.js";
import { sharedExpenseOrigin } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { isCountedShare } from "../utils/shareAcceptance.js";
import { debtPosition } from "../utils/debtDirection.js";
import { withDebtSettlementDeletionFlags } from "../utils/settlementDeletion.js";
import { projectDebtForViewer } from "../utils/settlementPrivacy.js";
import { debtInclude, publicTransactionSelect } from "../utils/debtInclude.js";
import { loadApprovableSettlementRequest, planSettlementApproval, resolveSettlementCurrencyFields } from "./settlementPlan.service.js";
import { publicUserSelect, publicizeUsers } from "../../users/utils/publicUser.js";

const KEPT_NOTE = "Kept by the person who was owed it; nothing was returned";

const approvedRequestInclude = {
  debtor: { select: publicUserSelect },
  creditor: { select: publicUserSelect },
  sharedExpenseParticipant: {
    include: {
      sharedExpense: {
        include: {
          owner: { select: publicUserSelect },
          transaction: { select: publicTransactionSelect }
        }
      },
      user: { select: publicUserSelect }
    }
  }
} as const;

/** Marks a shared expense `settled` once none of its participants have an unpaid balance; pass `client` to run inside an open transaction. */
export async function settleSharedExpenseIfComplete(
  sharedExpenseId: string,
  client: Prisma.TransactionClient | typeof prisma = prisma
) {
  const remainingParticipants = await client.sharedExpenseParticipant.count({
    where: {
      sharedExpenseId,
      status: { not: "paid" }
    }
  });

  if (remainingParticipants === 0) {
    await client.sharedExpense.update({
      where: { id: sharedExpenseId },
      data: { status: "settled" }
    });
  }
}

/**
 * Marks a debt fully paid by its creditor, bypassing the settlement-request approval flow. For an app-user debtor it also
 * records an approved settlement for the outstanding amount (null accounts and transactions) so the payment can be deleted later.
 * When money is owed back (more was paid than the share) the creditor is whoever paid, and this records it as already
 * returned, or with `keep` as kept by them.
 * Runs Serializable, including the expense's `settled` update; a concurrent writer makes it answer 409 "please retry".
 * Pending requests stay pending and no transaction is written; a manual (user-less) debtor has no row because requests require a debtor user.
 */
export async function settleDebtDirectly(userId: string, debtId: string, { keep }: Pick<DirectSettlementInput, "keep"> = {}) {
  const result = await runSerializable(async (tx) => {
    const debt = await tx.sharedExpenseParticipant.findFirst({
      where: {
        id: debtId,
        OR: [{ sharedExpense: { ownerUserId: userId } }, { userId }]
      },
      include: debtInclude
    });
    if (!debt) throw notFound("Debt");

    const direction = debtPosition(debt);
    // A manual participant cannot act, so the owner also records what was returned to them.
    const ownsManual = !debt.userId && debt.sharedExpense.ownerUserId === userId && debt.paidAmount.gt(debt.shareAmount);
    if (!direction || (direction.creditorUserId !== userId && !ownsManual)) throw notFound("Debt");

    if (!isCountedShare(debt)) {
      throw new HttpError(400, "This share has not been accepted");
    }

    const outstandingAmount = debtOutstanding(debt);
    if (outstandingAmount.lte(0)) {
      throw new HttpError(400, "Debt is already settled");
    }

    if (keep && !debt.paidAmount.gt(debt.shareAmount)) {
      throw new HttpError(400, "Only money that is owed back can be kept");
    }

    const returned = debt.paidAmount.gt(debt.shareAmount);
    const paidClaim = await tx.sharedExpenseParticipant.updateMany({
      where: { id: debt.id, paidAmount: debt.paidAmount },
      data: {
        paidAmount: debt.shareAmount,
        status: "paid",
        // Keeping the excess lowers what the owner may restore without asking to the share that is left.
        ...(ownsManual || keep ? { corrections: appendCorrection(debt, debt.shareAmount, debt.shareAmount, keep) } : {})
      }
    });
    if (paidClaim.count !== 1) throw new HttpError(409, "The debt changed while settling; please retry");
    // An owner settling for a manual participant is their own debtor: there is nobody to record a request with or tell.
    const otherDebtorId = direction.debtorUserId === userId ? null : direction.debtorUserId;
    if (otherDebtorId) {
      await tx.settlementRequest.create({
        data: {
          sharedExpenseParticipantId: debt.id,
          debtorUserId: otherDebtorId,
          creditorUserId: userId,
          amount: outstandingAmount,
          status: "approved",
          approvedAt: new Date(),
          ...(keep ? { note: KEPT_NOTE } : {})
        }
      });
    }
    await settleSharedExpenseIfComplete(debt.sharedExpenseId, tx);
    const updatedDebt = await tx.sharedExpenseParticipant.findUniqueOrThrow({
      where: { id: debt.id },
      include: debtInclude
    });

    const { groupId } = sharedExpenseOrigin(debt.sharedExpense);
    if (otherDebtorId && keep) {
      await createNotifications(tx, [
        {
          userId: otherDebtorId,
          senderUserId: userId,
          type: "settlement_approved",
          title: "Nothing to return",
          message: `${SENDER_PLACEHOLDER} kept the money for ${debt.sharedExpense.title}. You no longer owe it.`,
          metadata: { sharedExpenseId: debt.sharedExpenseId, participantId: debt.id, ...(groupId ? { groupId } : {}) }
        }
      ]);
    } else if (otherDebtorId) {
      await createNotifications(tx, [
        {
          userId: otherDebtorId,
          senderUserId: userId,
          type: "settlement_approved",
          title: returned ? "Return confirmed" : "Settlement approved",
          message: returned
            ? `${SENDER_PLACEHOLDER} confirmed getting the money back for ${debt.sharedExpense.title}. You no longer owe it.`
            : `Your settlement for ${debt.sharedExpense.title} was approved.`,
          metadata: {
            sharedExpenseId: debt.sharedExpenseId,
            participantId: debt.id,
            ...(groupId ? { groupId } : {})
          }
        },
        {
          userId: otherDebtorId,
          senderUserId: userId,
          type: "settlement_payment_registration_needed",
          title: "Register settlement payment",
          message: `${returned ? `The money back for ${debt.sharedExpense.title} was confirmed.` : `Your settlement for ${debt.sharedExpense.title} was approved.`} No transaction was created automatically and your account balances did not change; if you record the payment as a transaction in your own ledger, tick "Settlement, not counted" so it is not counted twice.`,
          metadata: {
            sharedExpenseId: debt.sharedExpenseId,
            participantId: debt.id,
            ...(groupId ? { groupId } : {})
          }
        }
      ]);
    }

    return { debt: updatedDebt };
  }, "The debt changed while settling; please retry", { retry: true });

  return { debt: await projectDebtForViewer(publicizeUsers(balanceDebt(withDebtSettlementDeletionFlags(result.debt))), userId) };
}

/**
 * Approves a pending settlement request and automatically creates the debtor expense and creditor income transactions, linked to each other.
 * Runs Serializable. Everything (request claim, `paidAmount`, both transactions and relations, request links, the debtor notification and the
 * shared expense's `settled` status) commits or rolls back together. Rate lookups run before the transaction opens, and
 * the plan is re-validated inside it. An already approved request answers 409; concurrent approvals resolve through the
 * request and `paidAmount` compare-and-set claims, so at most one pair is ever created.
 */
export async function approveSettlement(
  userId: string,
  settlementRequestId: string,
  body: {
    accountId: string;
    accountAmount?: string;
    categoryId: string;
    expenseOffsetCategoryId?: string | null;
  }
) {
  const pending = await loadApprovableSettlementRequest(prisma, userId, settlementRequestId);
  const currencyFields = await resolveSettlementCurrencyFields(prisma, pending);

  const result = await runSerializable(async (tx) => {
    const plan = await planSettlementApproval(tx, userId, settlementRequestId, body);
    const { request, debt, origin } = plan;

    const approvedAt = new Date();
    const requestClaim = await tx.settlementRequest.updateMany({
      where: { id: request.id, status: "pending" },
      data: { status: "approved", approvedAt }
    });
    if (requestClaim.count !== 1) throw conflict("This settlement request was already resolved");
    const paidClaim = await tx.sharedExpenseParticipant.updateMany({
      where: { id: debt.id, paidAmount: debt.paidAmount },
      data: { paidAmount: plan.paidAmount, status: plan.status }
    });
    if (paidClaim.count !== 1) throw conflict("The debt changed while approving; please retry");

    const debtorTransaction = await tx.transaction.create({
      data: {
        userId: request.debtorUserId,
        name: plan.transactionName,
        amount: request.amount,
        ...currencyFields.debtor,
        ...plan.debtorApplied,
        type: "expense",
        isSettlement: true,
        date: approvedAt,
        accountId: request.debtorAccountId!,
        categoryId: request.debtorCategoryId!,
        groupId: origin.groupId,
        notes: plan.notes || null
      }
    });
    const creditorTransaction = await tx.transaction.create({
      data: {
        userId: request.creditorUserId,
        name: plan.transactionName,
        amount: request.amount,
        ...currencyFields.creditor,
        ...plan.creditorApplied,
        type: "income",
        isSettlement: true,
        accountId: plan.accountId,
        categoryId: plan.categoryId,
        date: approvedAt,
        groupId: origin.groupId,
        notes: plan.notes || null
      }
    });
    await tx.transactionRelation.createMany({
      data: [
        { transactionId: debtorTransaction.id, relatedTransactionId: creditorTransaction.id, relationType: "settlement_payment" },
        { transactionId: creditorTransaction.id, relatedTransactionId: debtorTransaction.id, relationType: "settlement_payment" }
      ]
    });
    await tx.settlementRequest.update({
      where: { id: request.id },
      data: {
        creditorAccountId: plan.accountId,
        creditorCategoryId: plan.categoryId,
        debtorTransactionId: debtorTransaction.id,
        creditorTransactionId: creditorTransaction.id
      }
    });

    await settleSharedExpenseIfComplete(debt.sharedExpenseId, tx);

    await createNotifications(tx, [
      {
        userId: request.debtorUserId,
        senderUserId: userId,
        type: "settlement_approved",
        title: "Settlement approved",
        message: `${SENDER_PLACEHOLDER} approved your ${moneyText(request.amount, debt.currency)} settlement for ${debt.sharedExpense.title}. A transaction was created automatically.`,
        metadata: {
          settlementRequestId: request.id,
          sharedExpenseId: debt.sharedExpenseId,
          participantId: debt.id,
          debtorTransactionId: debtorTransaction.id,
          ...(origin.groupId ? { groupId: origin.groupId } : {})
        }
      }
    ]);

    const [settlementRequest, updatedDebt] = await Promise.all([
      tx.settlementRequest.findUniqueOrThrow({ where: { id: request.id }, include: approvedRequestInclude }),
      tx.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: debt.id }, include: debtInclude })
    ]);
    return { settlementRequest, debt: updatedDebt };
  }, "The debt changed while approving; please retry", { retry: true });

  return projectDebtForViewer(
    publicizeUsers({
      settlementRequest: result.settlementRequest,
      debt: balanceDebt(withDebtSettlementDeletionFlags(result.debt))
    }),
    userId
  );
}

/** One entry of a batch approval: the approved settlement, or why this entry failed. */
export type BatchApprovalResult =
  | ({ status: "approved"; settlementRequestId: string } & Awaited<ReturnType<typeof approveSettlement>>)
  | { status: "failed"; settlementRequestId: string; statusCode: number; error: string };

/**
 * Approves each entry in `approvals` through {@link approveSettlement}, each as its own atomic approval.
 * A failing entry is reported in its result and the remaining entries still run; entries that were already approved
 * (including a repeated id) come back as failed with a 409, never as a second pair.
 */
export async function approveBatchSettlements(
  userId: string,
  approvals: {
    settlementRequestId: string;
    accountId: string;
    accountAmount?: string;
    categoryId: string;
    expenseOffsetCategoryId?: string | null;
  }[]
): Promise<BatchApprovalResult[]> {
  const results: BatchApprovalResult[] = [];
  for (const approval of approvals) {
    try {
      const approved = await approveSettlement(userId, approval.settlementRequestId, approval);
      results.push({ status: "approved", settlementRequestId: approval.settlementRequestId, ...approved });
    } catch (error) {
      if (error instanceof HttpError) {
        results.push({
          status: "failed",
          settlementRequestId: approval.settlementRequestId,
          statusCode: error.statusCode,
          error: error.message
        });
      } else {
        results.push({
          status: "failed",
          settlementRequestId: approval.settlementRequestId,
          statusCode: 500,
          error: "Approval failed unexpectedly; nothing was changed for this entry"
        });
      }
    }
  }

  return results;
}

/**
 * Withdraws the caller's own pending settlement request and notifies the creditor, in one database transaction.
 * The claim on `status: "pending"` is the one approve and reject use, so only one of the three wins; the losers get 409.
 * Writes no transaction and leaves the debt untouched, and reads no account or category, so a request whose category or
 * account is gone can still be closed. Anyone but the debtor gets 404.
 */
export async function withdrawSettlement(userId: string, settlementRequestId: string) {
  const withdrawnRequest = await prisma.$transaction(async (tx) => {
    const claim = await tx.settlementRequest.updateMany({
      where: { id: settlementRequestId, debtorUserId: userId, status: "pending" },
      data: { status: "withdrawn" }
    });
    if (claim.count !== 1) {
      const resolved = await tx.settlementRequest.findFirst({
        where: { id: settlementRequestId, debtorUserId: userId },
        select: { id: true }
      });
      if (resolved) throw conflict("This settlement request was already resolved");
      throw notFound("Settlement request");
    }

    const request = await tx.settlementRequest.findUniqueOrThrow({
      where: { id: settlementRequestId },
      include: approvedRequestInclude
    });
    const debt = request.sharedExpenseParticipant;
    const { groupId } = sharedExpenseOrigin(debt.sharedExpense);
    await createNotifications(tx, [
      {
        userId: request.creditorUserId,
        senderUserId: userId,
        type: "settlement_withdrawn",
        title: "Settlement request withdrawn",
        message: `${SENDER_PLACEHOLDER} withdrew their ${moneyText(request.amount, debt.currency)} settlement request for ${debt.sharedExpense.title}.`,
        metadata: {
          settlementRequestId: request.id,
          sharedExpenseId: debt.sharedExpenseId,
          participantId: debt.id,
          ...(groupId ? { groupId } : {})
        }
      }
    ]);
    return request;
  });

  return projectDebtForViewer(publicizeUsers(withdrawnRequest), userId);
}

/** Rejects a pending settlement request the caller is the creditor on. */
export async function rejectSettlement(
  userId: string,
  settlementRequestId: string
) {
  const claim = await prisma.settlementRequest.updateMany({
    where: { id: settlementRequestId, creditorUserId: userId, status: "pending" },
    data: { status: "rejected" }
  });
  if (claim.count !== 1) {
    const resolved = await prisma.settlementRequest.findFirst({
      where: { id: settlementRequestId, creditorUserId: userId },
      select: { id: true }
    });
    if (resolved) throw conflict("This settlement request was already resolved");
    throw notFound("Settlement request");
  }

  const rejectedRequest = await prisma.settlementRequest.findUniqueOrThrow({
    where: { id: settlementRequestId },
    include: approvedRequestInclude
  });

  const rejectedGroupId = sharedExpenseOrigin(rejectedRequest.sharedExpenseParticipant.sharedExpense).groupId;
  await createNotifications(prisma, [
    {
      userId: rejectedRequest.debtorUserId,
      senderUserId: userId,
      type: "settlement_rejected",
      title: "Settlement rejected",
      message: `${SENDER_PLACEHOLDER} rejected your ${moneyText(
        rejectedRequest.amount,
        rejectedRequest.sharedExpenseParticipant.currency
      )} settlement for ${rejectedRequest.sharedExpenseParticipant.sharedExpense.title}.`,
      metadata: {
        settlementRequestId: rejectedRequest.id,
        sharedExpenseId:
          rejectedRequest.sharedExpenseParticipant.sharedExpenseId,
        participantId: rejectedRequest.sharedExpenseParticipantId,
        ...(rejectedGroupId ? { groupId: rejectedGroupId } : {})
      }
    }
  ]);

  return projectDebtForViewer(publicizeUsers(rejectedRequest), userId);
}
