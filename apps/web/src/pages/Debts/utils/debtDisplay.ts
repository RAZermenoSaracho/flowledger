import type { Debt, PersonBalance, SettlementRequest } from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import { compare, isNonZero, isPositive, subtract } from "../../../utils/money";
import { formatPublicUser } from "../../../utils/publicUser";
import { sharedExpenseOrigin, type SharedExpenseOrigin } from "../../../utils/sharedExpenseOrigin";
import { formatEnumLabel } from "../../../utils/enumLabels";

/** Shared expense title for a debt. */
export function debtTitle(debt: Debt) {
  return debt.sharedExpense.title;
}

/** Display name of the debt's non-owner participant, falling back to the stored participant name. */
export function participantName(debt: Debt) {
  return debt.user ? formatPublicUser(debt.user) : debt.participantName;
}

/** Display name of whichever party (owner or participant) on the debt matches the given user id. */
export function partyName(debt: Debt, userId?: string | null) {
  if (!userId) return undefined;
  if (userId === debt.sharedExpense.ownerUserId)
    return debt.sharedExpense.owner
      ? formatPublicUser(debt.sharedExpense.owner)
      : undefined;
  if (userId === debt.userId) return participantName(debt);
  if (
    !debt.userId &&
    (userId === debt.debtorUserId || userId === debt.creditorUserId)
  ) {
    return participantName(debt);
  }
  return undefined;
}

/** The counterparty (key/person/fallback name) on a debt relative to the viewer. */
export function otherParty(debt: Debt, viewerUserId?: string | null) {
  const otherUserId =
    debt.debtorUserId === viewerUserId
      ? debt.creditorUserId
      : debt.debtorUserId;
  const person =
    otherUserId === debt.sharedExpense.ownerUserId
      ? debt.sharedExpense.owner
      : otherUserId === debt.userId
        ? debt.user
        : undefined;

  return {
    key: otherUserId ?? `participant:${debt.id}`,
    person,
    fallbackName:
      partyName(debt, otherUserId) ?? participantName(debt) ?? "Unknown user"
  };
}

/** Display name for a `PersonBalance`, falling back to its stored name. */
export function displayPerson(balance: PersonBalance) {
  return balance.person
    ? formatPublicUser(balance.person)
    : balance.fallbackName;
}

/** "income split" or "expense split" label for the transaction a debt originated from. */
export function transactionTypeLabel(debt: Debt) {
  return sharedExpenseOrigin(debt.sharedExpense).type === "income"
    ? "income split"
    : "expense split";
}

/**
 * One-line invitation summary for a proposed share, worded by the origin transaction's debt direction (expense: participant
 * owes owner; income: owner owes participant) and the viewer's role. An unknown origin type gets direction-neutral wording.
 */
export function invitationSummary(
  type: SharedExpenseOrigin["type"],
  viewer: "participant" | "owner",
  names: { owner: string; participant: string },
  share: string
) {
  if (type === "expense") {
    return viewer === "participant"
      ? `${names.owner} asks you to cover ${share}`
      : `${names.participant} owes you ${share}`;
  }
  if (type === "income") {
    return viewer === "participant"
      ? `${names.owner} will owe you ${share}`
      : `You owe ${names.participant} ${share}`;
  }
  return viewer === "participant"
    ? `${names.owner} shares ${share} with you`
    : `${names.participant}'s share: ${share}`;
}

/** Whether more was paid than the share, so the excess is owed back to whoever paid. */
export function isOwedBack(debt: Debt) {
  return compare(debt.paidAmount, debt.shareAmount, debt.currency) > 0;
}

/** Whether a settlement returned money: its debtor is the party the debt's split would normally pay. */
export function isReturnSettlement(debt: Debt, request: { debtorUserId: string }) {
  const { type } = sharedExpenseOrigin(debt.sharedExpense);
  return request.debtorUserId === (type === "income" ? debt.userId : debt.sharedExpense.ownerUserId);
}

/** A direct settlement is its creditor's own word, taken back without approval unless money is now owed back to the other person. */
export function canUndoAlone(debt: Debt, request: SettlementRequest, viewerUserId: string) {
  const owedBack = compare(debt.paidAmount, debt.shareAmount, debt.currency) * (isReturnSettlement(debt, request) ? -1 : 1) > 0;
  return isDirectSettlementRequest(request) && request.creditorUserId === viewerUserId && !owedBack;
}

/** Indicator text shown when a settlement's linked transaction was deleted. */
export const LINKED_TRANSACTION_DELETED_LABEL = "Linked transaction deleted";

/** Whether either side's settlement transaction was deleted after the settlement was recorded. */
export function hasDeletedLinkedTransaction(request: {
  debtorTransactionDeleted?: boolean;
  creditorTransactionDeleted?: boolean;
}) {
  return Boolean(request.debtorTransactionDeleted || request.creditorTransactionDeleted);
}

/**
 * Whether a settlement request actually changed the debt's paid amount, mirroring the server's applied rule: approved with
 * a creditor account, or approved with no accounts at all (direct settle). Approved with only a debtor account is a legacy
 * record that was never applied and cannot be reversed.
 */
export function isAppliedSettlementRequest(request: {
  status: string;
  applied?: boolean;
  debtorAccountId?: string | null;
  creditorAccountId?: string | null;
}) {
  if (request.applied !== undefined) return request.applied;
  return request.status === "approved" && (Boolean(request.creditorAccountId) || !request.debtorAccountId);
}

/** Whether a settlement was a direct settle (no transactions were created); read from the server flag because the counterparty's account ids are not sent. */
export function isDirectSettlementRequest(request: { direct?: boolean }) {
  return request.direct === true;
}

/** Human-readable "counterparty · split type · amount settled" description of a debt for the viewer. */
export function debtDescription(debt: Debt, viewerUserId?: string) {
  const otherPartyName =
    debt.debtorUserId === viewerUserId
      ? partyName(debt, debt.creditorUserId)
      : partyName(debt, debt.debtorUserId);

  const amounts = isOwedBack(debt)
    ? `${formatMoney(debt.paidAmount, debt.currency)} paid on a ${formatMoney(debt.shareAmount, debt.currency)} share, the excess to be returned`
    : `${formatMoney(debt.paidAmount, debt.currency)} settled of ${formatMoney(debt.shareAmount, debt.currency)}`;

  return `${otherPartyName ?? "Unknown user"} · ${transactionTypeLabel(debt)} · ${amounts}${
    debt.sharedExpense.originTransactionDeleted ? " · Original transaction deleted" : ""
  }${(debt.settlementRequests ?? []).some(hasDeletedLinkedTransaction) ? ` · ${LINKED_TRANSACTION_DELETED_LABEL}` : ""}`;
}

/** Derives a "Settled" / "Settlement pending (partial|full)" / humanized status label for a debt, from the same pending request {@link requestCoverage} uses. */
export function statusLabel(debt: Debt) {
  if (!isPositive(debt.outstandingAmount, debt.currency)) return isNonZero(debt.shareAmount) ? "Settled" : "Cancelled";
  const pending = pendingRequestFor(debt);
  if (pending) {
    return requestCoverage(debt, pending).full ? "Settlement pending (full)" : "Settlement pending (partial)";
  }
  if (isOwedBack(debt)) return "To be returned";
  return formatEnumLabel(debt.status);
}

/**
 * The debt's pending settlement request, if any. Relies on the server invariant that a debt has at most one pending request:
 * `createSettlementRequest` (`debts/services/create.service.ts`) rejects a request above outstanding-minus-pending with 400 and, when the amount fits but one is already pending, with 409, inside a Serializable transaction.
 */
export function pendingRequestFor(debt: Debt): SettlementRequest | undefined {
  return (debt.settlementRequests ?? []).find((request) => request.status === "pending");
}

/** Whether a debt can take a new settlement request: nothing pending and something still outstanding. */
export function isRequestable(debt: Debt) {
  // Money owed back to a manual participant has nobody to approve a request: the owner records it instead.
  return !(isOwedBack(debt) && !debt.userId) && !pendingRequestFor(debt) && isNonZero(availableSettlementAmount(debt));
}

/**
 * How the debt's single pending request (see {@link pendingRequestFor}) relates to the outstanding amount: `full` when it covers
 * all of it, else the `remaining` amount after approval.
 */
export function requestCoverage(debt: Debt, request: SettlementRequest) {
  const full = compare(request.amount, debt.outstandingAmount, debt.currency) >= 0;
  return {
    full,
    remaining: full ? "0" : subtract(debt.outstandingAmount, request.amount, debt.currency)
  };
}

/** Outstanding amount still available to settle as an exact decimal string in the debt's currency: outstanding minus already-pending settlement amount, floored at zero. */
export function availableSettlementAmount(debt: Debt): string {
  return compare(debt.outstandingAmount, debt.pendingSettlementAmount, debt.currency) > 0
    ? subtract(debt.outstandingAmount, debt.pendingSettlementAmount, debt.currency)
    : "0";
}

/** Whether the viewer can settle the debt directly: they are its creditor and something is still outstanding. */
export function canSettleDirectly(debt: Debt, viewerUserId?: string | null) {
  return (
    Boolean(viewerUserId) &&
    debt.creditorUserId === viewerUserId &&
    isNonZero(debt.outstandingAmount)
  );
}
