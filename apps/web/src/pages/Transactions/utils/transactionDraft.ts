import type { WritableTransactionType } from "@flowledger/shared";
import type { Transaction } from "../../../types/transactions.types";
import { transactionDateInputValue } from "../../../utils/dateTime";
import { isNonZero, sum } from "../../../utils/money";
import type {
  ParticipantDraft,
  TransactionDraft
} from "../types/transactions.types";
import type { TransactionPrefill } from "./transactionPrefill";

/** Builds the saved-values draft of an existing transaction; the date is its local `datetime-local` value. */
export function draftFromTransaction(transaction: Transaction): TransactionDraft {
  const shared = transaction.sharedExpense;
  // Cancelled shares (0) are history: they are left out, and naming the person again restores them.
  const live = (shared?.participants ?? []).filter((participant) => isNonZero(participant.shareAmount));
  return {
    name: transaction.name,
    amount: transaction.amount,
    // Plain notation: the input and the amount schema take no exponent.
    amountInPreferredCurrency:
      transaction.amountInPreferredCurrency == null
        ? ""
        : transaction.amountInPreferredCurrency.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 18 }),
    accountAmount:
      transaction.account && transaction.account.currency !== transaction.executionCurrency
        ? (transaction.accountAmount ?? "")
        : "",
    destinationAmount:
      transaction.type === "transfer" &&
      transaction.transferToAccount &&
      transaction.transferToAccount.currency !== transaction.executionCurrency
        ? (transaction.destinationAmount ?? "")
        : "",
    feeAmount: transaction.feeAmount ?? "",
    feeCurrency: transaction.feeCurrency ?? "",
    executionCurrency: transaction.executionCurrency,
    // A trade is shown read-only and never reaches this draft's form.
    type: transaction.type as WritableTransactionType,
    date: transactionDateInputValue(transaction),
    accountId: transaction.accountId ?? "",
    transferToAccountId: transaction.transferToAccountId ?? "",
    categoryId: transaction.categoryId ?? "",
    expenseOffsetCategoryId: transaction.expenseOffsetCategoryId ?? "",
    creditCardKind: transaction.creditCardKind ?? "",
    groupId: transaction.groupId ?? "",
    notes: transaction.notes ?? "",
    isSettlement: transaction.isSettlement ?? false,
    isShared: live.length > 0,
    sharedTitle: shared?.title ?? "",
    participants: live.map(
      (participant): ParticipantDraft => ({
        draftId: participant.id,
        id: participant.id,
        paidAmount: participant.paidAmount,
        status: participant.status,
        acceptance: participant.acceptance,
        userId: participant.userId,
        participantName: participant.participantName,
        source: participant.userId ? "app" : "manual",
        shareAmount: participant.shareAmount
      })
    )
  };
}

/** Builds the initial draft of a new transaction: an expense dated `now`, in `currency`, overlaid with the validated `prefill`. */
export function newTransactionDraft(
  currency: string,
  now: string,
  prefill: TransactionPrefill = {}
): TransactionDraft {
  return {
    name: "",
    amount: "",
    amountInPreferredCurrency: "",
    accountAmount: "",
    destinationAmount: "",
    feeAmount: "",
    feeCurrency: "",
    executionCurrency: currency,
    type: "expense",
    date: now,
    accountId: "",
    transferToAccountId: "",
    categoryId: "",
    expenseOffsetCategoryId: "",
    creditCardKind: "",
    groupId: "",
    notes: "",
    isSettlement: false,
    isShared: false,
    sharedTitle: "",
    participants: [],
    ...prefill
  };
}

/** Exact sum of the participants' share inputs in `currency`, ignoring blank or invalid ones. */
export function sumParticipantShares(participants: ParticipantDraft[], currency: string): string {
  return sum(
    participants.map((participant) => participant.shareAmount),
    currency
  );
}

/** Whether a stored line is settled (accepted and fully paid). Judged by stored status, not by the editable input. */
export function isShareLocked(participant: ParticipantDraft): boolean {
  return participant.status === "paid" && participant.acceptance === "accepted";
}

/** Whether `userId` may get another allocation line: no line yet, or every existing line has a payment. */
export function canAddAllocation(participants: ParticipantDraft[], userId: string): boolean {
  return participants
    .filter((participant) => participant.userId === userId)
    .every((participant) => isNonZero(participant.paidAmount));
}
