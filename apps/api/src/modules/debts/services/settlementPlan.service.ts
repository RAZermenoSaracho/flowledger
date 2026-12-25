import type { ParticipantStatus, Prisma } from "@prisma/client";
import { HttpError, conflict, notFound } from "../../../utils/httpError.js";
import { moneyText } from "../../notifications/utils/moneyText.js";
import { sharedExpenseOrigin } from "../../shared-expenses/utils/sharedExpenseOrigin.js";
import { resolveAppliedAmounts } from "../../transactions/utils/appliedAmounts.js";
import { resolveTransactionCurrencyFields } from "../../transactions/utils/transactionCurrency.js";
import { UnpublishedPriceError } from "../../currencies/utils/priceOutageError.js";
import { publicUserSelect } from "../../users/utils/publicUser.js";
import type { SettlementApprovalChoices } from "../types/debts.types.js";
import { debtOutstanding, participantStatus, settlementNotes } from "../utils/debtCalculations.js";
import { isSettlementDirectionCurrent } from "../utils/debtDirection.js";
import { publicTransactionSelect } from "../utils/debtInclude.js";
import { SettlementPlanError } from "../utils/settlementPlanError.js";
import {
  assertSettlementAccount,
  assertSettlementCategory,
  resolveSettlementExpenseOffsetCategoryId
} from "./settlementValidation.service.js";

type Client = Prisma.TransactionClient;
type CurrencyFields = Awaited<ReturnType<typeof resolveTransactionCurrencyFields>>;

/** Currency valuation fields of both settlement transactions, looked up before the approval transaction opens (may call the rate provider). */
export type SettlementCurrencyFields = { debtor: CurrencyFields; creditor: CurrencyFields };

/** 400 text for an approval above the remaining debt: states the remaining balance, with a distinct message once it is 0. */
export function exceedsBalanceMessage(outstanding: Prisma.Decimal, currency: string) {
  if (outstanding.lte(0)) {
    return "Settlement request cannot be approved: the debt has no remaining balance (it may have been settled directly)";
  }
  return `Settlement request exceeds the remaining balance of ${moneyText(outstanding, currency)}; the debt may have been settled directly`;
}

const REQUESTER_ACCOUNT_MESSAGE =
  "The requester's source account is no longer available. Reject this request and ask them to submit a new one.";
const REQUESTER_CATEGORY_MESSAGE =
  "The requester's expense category is no longer available. Reject this request and ask them to submit a new one.";

async function asSide<T>(side: "you" | "requester", message: string | null, run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError && error.statusCode === 400 && !(error instanceof SettlementPlanError)) {
      throw new SettlementPlanError(side, message ?? error.message, error.details);
    }
    throw error;
  }
}

/**
 * Loads the pending settlement request the caller is creditor of, with its debt, expense and parties.
 * A request that is already approved answers 409 "already approved" (so retries and double clicks are explicit);
 * anything else missing, rejected, or not the caller's is a 404.
 */
export async function loadApprovableSettlementRequest(client: Client, userId: string, settlementRequestId: string) {
  // This covers only a concurrent delete of the original transaction. Prisma loads the shared expense and its transaction in separate queries, so a concurrent delete of the
  // original can be seen half-applied (transactionId set, transaction gone); a reload sees the detached snapshot. Three tries cover the single delete.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const request = await client.settlementRequest.findFirst({
      where: { id: settlementRequestId, creditorUserId: userId, status: "pending" },
      include: {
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
        },
        debtor: { select: publicUserSelect },
        creditor: { select: publicUserSelect }
      }
    });
    if (!request) break;
    const expense = request.sharedExpenseParticipant.sharedExpense;
    if (expense.transactionId === null || expense.transaction !== null || attempt === 2) return request;
  }

  const approved = await client.settlementRequest.findFirst({
    where: { id: settlementRequestId, creditorUserId: userId, status: "approved" },
    select: { id: true }
  });
  if (approved) throw conflict("This settlement request was already approved");
  throw notFound("Settlement request");
}

/** Looks up both parties' preferred-currency valuation fields for a loaded request; call it before opening the approval transaction because it may reach the rate provider. */
export async function resolveSettlementCurrencyFields(
  client: Client,
  request: Pick<Awaited<ReturnType<typeof loadApprovableSettlementRequest>>, "debtorUserId" | "creditorUserId" | "amount"> & {
    sharedExpenseParticipant: { currency: string };
  }
): Promise<SettlementCurrencyFields> {
  const currency = request.sharedExpenseParticipant.currency;
  const [debtorUser, creditorUser] = await Promise.all([
    client.user.findUniqueOrThrow({ where: { id: request.debtorUserId }, select: { preferredCurrency: true } }),
    client.user.findUniqueOrThrow({ where: { id: request.creditorUserId }, select: { preferredCurrency: true } })
  ]);
  const [debtor, creditor] = await Promise.all([
    resolveTransactionCurrencyFields({ executionCurrency: currency, amount: request.amount, preferredCurrency: debtorUser.preferredCurrency }),
    resolveTransactionCurrencyFields({ executionCurrency: currency, amount: request.amount, preferredCurrency: creditorUser.preferredCurrency })
  ]).catch((error: unknown) => {
    if (!(error instanceof UnpublishedPriceError)) throw error;
    throw new HttpError(502, `${error.message}. Use "Settle directly" instead, which records no transactions.`);
  });
  return { debtor, creditor };
}

/**
 * The single source of truth for what approving a settlement request would do: loads the pending request (creditor-scoped),
 * validates direction, remaining balance, both parties' accounts and categories and the applied amounts, and returns the
 * values both transactions will be created from. It writes nothing, so the approval-preview endpoint and `approveSettlement`
 * share it and cannot disagree. Failures are {@link SettlementPlanError}s naming the party concerned, without ids.
 */
export async function planSettlementApproval(
  client: Client,
  userId: string,
  settlementRequestId: string,
  choices: SettlementApprovalChoices
) {
  const request = await loadApprovableSettlementRequest(client, userId, settlementRequestId);
  const debt = request.sharedExpenseParticipant;
  if (!isSettlementDirectionCurrent(debt, request)) {
    throw new HttpError(400, "Settlement request does not match the current debt direction");
  }

  const outstanding = debtOutstanding(debt);
  if (request.amount.gt(outstanding)) {
    throw new HttpError(400, exceedsBalanceMessage(outstanding, debt.currency));
  }
  const paidAmount = debt.paidAmount.plus(request.amount);
  const status: ParticipantStatus = participantStatus(debt.shareAmount, paidAmount);
  if (paidAmount.gt(debt.shareAmount)) {
    throw new HttpError(400, exceedsBalanceMessage(outstanding, debt.currency));
  }

  if (!request.debtorAccountId) {
    throw new SettlementPlanError("requester", REQUESTER_ACCOUNT_MESSAGE);
  }
  if (!request.debtorCategoryId) {
    throw new SettlementPlanError("requester", REQUESTER_CATEGORY_MESSAGE);
  }
  if (!choices.accountId) throw new SettlementPlanError("you", "Choose the account that receives the payment");
  if (!choices.categoryId) throw new SettlementPlanError("you", "Choose an income category for the payment");
  const { accountId, categoryId } = choices;

  const origin = sharedExpenseOrigin(debt.sharedExpense);
  const debtorAccount = await asSide("requester", REQUESTER_ACCOUNT_MESSAGE, () =>
    assertSettlementAccount(client, request.debtorUserId, request.debtorAccountId!)
  );
  await asSide("requester", REQUESTER_CATEGORY_MESSAGE, () =>
    assertSettlementCategory(client, request.debtorUserId, request.debtorCategoryId!, "expense", origin.groupId)
  );
  const creditorAccount = await asSide("you", null, () =>
    assertSettlementAccount(client, request.creditorUserId, accountId)
  );
  await asSide("you", null, () =>
    assertSettlementCategory(client, request.creditorUserId, categoryId, "income", origin.groupId)
  );
  const expenseOffsetCategoryId = await asSide("you", null, () =>
    resolveSettlementExpenseOffsetCategoryId(client, {
      userId: request.creditorUserId,
      requestedCategoryId: origin.type === "expense" ? choices.expenseOffsetCategoryId : null,
      defaultCategoryId: origin.type === "expense" ? origin.categoryId : null,
      groupId: origin.groupId
    })
  );

  const settlementAmount = request.amount.toFixed();
  const debtorApplied = resolveAppliedAmounts({
    type: "expense",
    amount: settlementAmount,
    executionCurrency: debt.currency,
    accountCurrency: debtorAccount.currency,
    accountAmount: request.debtorAccountAmount?.toFixed()
  });
  const creditorApplied = await asSide("you", null, async () =>
    resolveAppliedAmounts({
      type: "income",
      amount: settlementAmount,
      executionCurrency: debt.currency,
      accountCurrency: creditorAccount.currency,
      accountAmount: choices.accountAmount
    })
  );

  return {
    request,
    debt,
    origin,
    outstanding,
    paidAmount,
    status,
    debtorAccount,
    creditorAccount,
    accountId,
    categoryId,
    expenseOffsetCategoryId,
    debtorApplied,
    creditorApplied,
    transactionName: `Settlement: ${debt.sharedExpense.title}`,
    notes: settlementNotes({ note: request.note, paymentInfo: request.paymentInfo })
  };
}
