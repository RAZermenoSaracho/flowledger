import { Prisma } from "@prisma/client";
import { SENDER_PLACEHOLDER } from "../../notifications/utils/senderPlaceholder.js";
import { prisma } from "../../../db/prisma.js";
import { HttpError, notFound } from "../../../utils/httpError.js";
import { createNotifications } from "../../notifications/services/create.service.js";
import { moneyText } from "../../notifications/utils/moneyText.js";
import { resolveAppliedAmounts } from "../../transactions/utils/appliedAmounts.js";
import { assertAmountPrecision } from "../../shared-expenses/utils/assertions.js";
import { sharedExpenseOrigin } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { debtOutstanding, pendingSettlementTotal } from "../utils/debtCalculations.js";
import { isCountedShare } from "../utils/shareAcceptance.js";
import { getDebtDirection } from "../utils/debtDirection.js";
import { projectDebtForViewer } from "../utils/settlementPrivacy.js";
import { debtInclude, publicTransactionSelect } from "../utils/debtInclude.js";
import {
  assertSettlementAccount,
  assertSettlementCategory
} from "./settlementValidation.service.js";
import { publicUserSelect, publicizeUsers } from "../../users/utils/publicUser.js";

/**
 * Creates a settlement request for a debt, validating direction, currency shareability, the debtor-side applied amount (`accountAmount`, required when the account currency differs from the debt currency), outstanding balance, and account/category ownership before notifying the creditor.
 * The checks and the insert run in one Serializable transaction so concurrent requests cannot both pass them; a serialization failure is a 409 "Please retry".
 */
export async function createSettlementRequest(
  userId: string,
  debtId: string,
  body: {
    amount: string;
    accountAmount?: string;
    accountId: string;
    categoryId?: string;
    note?: string | null;
    paymentInfo?: string | null;
  }
) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const debt = await tx.sharedExpenseParticipant.findFirst({
          where: { id: debtId, userId: { not: null } },
          include: debtInclude
        });
        if (!debt) throw notFound("Debt");

        if (!isCountedShare(debt)) {
          throw new HttpError(400, "This share has not been accepted");
        }
        const direction = getDebtDirection(debt);
        if (!direction || direction.debtorUserId !== userId) {
          throw notFound("Debt");
        }
        if (!direction.creditorUserId) {
          throw notFound("Debt");
        }

        const outstandingAmount = debtOutstanding(debt);
        const pendingAmount = pendingSettlementTotal(debt);
        const requestAmount = new Prisma.Decimal(body.amount);
        const debtorAccount = await assertSettlementAccount(tx, userId, body.accountId);
        assertAmountPrecision(body.amount, debt.currency, "amount");
        const debtorApplied = resolveAppliedAmounts({
          type: "expense",
          amount: body.amount,
          executionCurrency: debt.currency,
          accountCurrency: debtorAccount.currency,
          accountAmount: body.accountAmount
        });
        await assertSettlementCategory(
          tx,
          userId,
          body.categoryId!,
          "expense",
          sharedExpenseOrigin(debt.sharedExpense).groupId
        );

        if (outstandingAmount.lte(0)) {
          throw new HttpError(400, "Debt is already settled");
        }
        if (requestAmount.gt(outstandingAmount.minus(pendingAmount))) {
          throw new HttpError(
            400,
            "Settlement request exceeds the outstanding balance"
          );
        }

        const duplicateRequest = await tx.settlementRequest.findFirst({
          where: {
            sharedExpenseParticipantId: debt.id,
            debtorUserId: userId,
            creditorUserId: direction.creditorUserId,
            status: "pending"
          }
        });
        if (duplicateRequest) {
          throw new HttpError(
            409,
            "A pending settlement request already exists for this debt"
          );
        }

        const settlementRequest = await tx.settlementRequest.create({
          data: {
            sharedExpenseParticipantId: debt.id,
            debtorUserId: userId,
            creditorUserId: direction.creditorUserId,
            amount: new Prisma.Decimal(body.amount),
            debtorAccountId: body.accountId,
            debtorAccountAmount: debtorApplied.accountAmount,
            debtorCategoryId: body.categoryId || null,
            note: body.note?.trim() || null,
            paymentInfo: body.paymentInfo?.trim() || null
          },
          include: {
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
          }
        });

        const { groupId } = sharedExpenseOrigin(settlementRequest.sharedExpenseParticipant.sharedExpense);
        await createNotifications(tx, [
          {
            userId: settlementRequest.creditorUserId,
            senderUserId: userId,
            type: "settlement_requested",
            title: "Settlement requested",
            message: `${SENDER_PLACEHOLDER} requested settlement of ${moneyText(
              settlementRequest.amount,
              settlementRequest.sharedExpenseParticipant.currency
            )} for ${settlementRequest.sharedExpenseParticipant.sharedExpense.title}.`,
            metadata: {
              settlementRequestId: settlementRequest.id,
              sharedExpenseId:
                settlementRequest.sharedExpenseParticipant.sharedExpenseId,
              participantId: settlementRequest.sharedExpenseParticipantId,
              ...(groupId ? { groupId } : {})
            }
          }
        ]);

        return await projectDebtForViewer(publicizeUsers(settlementRequest), userId);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new HttpError(409, "Please retry");
    }
    throw error;
  }
}

/** Creates a settlement request for each entry in `requests`, sequentially, reusing {@link createSettlementRequest}. */
export async function createBatchSettlementRequests(
  userId: string,
  requests: {
    debtId: string;
    amount: string;
    accountAmount?: string;
    accountId: string;
    categoryId?: string;
    note?: string | null;
    paymentInfo?: string | null;
  }[]
) {
  const settlementRequests = [];
  for (const request of requests) {
    settlementRequests.push(
      await createSettlementRequest(userId, request.debtId, request)
    );
  }

  return settlementRequests;
}
