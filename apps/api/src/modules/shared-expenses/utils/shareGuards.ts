import { Prisma } from "@prisma/client";
import { badRequest, conflict } from "../../../utils/httpError.js";
import type { GuardParticipant } from "../types/sharedExpenses.types.js";

/** Builds a 400 whose `details.issues.fieldErrors[field]` carries `message`, the shape the web forms read. */
export function fieldError(field: string, message: string) {
  return badRequest(message, {
    issues: { formErrors: [], fieldErrors: { [field]: [message] } }
  });
}

/** Sum of a participant's pending settlement requests. */
export function pendingRequestAmount(participant: Pick<GuardParticipant, "settlementRequests">) {
  return participant.settlementRequests
    .filter((request) => request.status === "pending")
    .reduce((sum, request) => sum.plus(request.amount), new Prisma.Decimal(0));
}

/** Whether a participant has any payment or a pending/approved settlement request. */
export function hasSettlementActivity(participant: GuardParticipant) {
  return (
    participant.paidAmount.gt(0) ||
    participant.settlementRequests.some((request) => request.status === "pending" || request.status === "approved")
  );
}

/** Whether an app user (not a manual participant) has accepted their share, which makes it an obligation only a reversal can end. */
function holdsAcceptedShare(participant: GuardParticipant) {
  return Boolean(participant.userId) && participant.acceptance === "accepted";
}

const reverseFirst = "this shared expense has accepted or paid shares. Ask the participants to reverse them first.";

/** Throws 400 on `type` when the transaction type changes (expense/income flip or to transfer) while a payment or pending request exists. */
export function assertTypeChangeAllowed(participants: GuardParticipant[], previousType: string, nextType: string) {
  if (previousType === nextType) return;
  const settled = participants.find(isSettledAllocation);
  if (settled) assertNotSettled(settled, "type");
  const blocking = participants.find(
    (participant) => participant.paidAmount.gt(0) || pendingRequestAmount(participant).gt(0)
  );
  if (blocking) {
    throw fieldError(
      "type",
      `Cannot change the transaction type: ${blocking.participantName} has payments or pending settlement requests.`
    );
  }
}

/** Whether an allocation is accepted and fully paid: from then on it is immutable and extra amounts need a new allocation. */
export function isSettledAllocation(participant: Pick<GuardParticipant, "acceptance" | "shareAmount" | "paidAmount">) {
  return (
    participant.acceptance === "accepted" && participant.paidAmount.gte(participant.shareAmount)
  );
}

/** Throws the 400 for any attempt to change or remove a settled allocation (see {@link isSettledAllocation}). */
export function assertNotSettled(participant: GuardParticipant, field: string) {
  if (isSettledAllocation(participant)) {
    throw fieldError(
      field,
      `${participant.participantName}'s allocation is fully settled and can't be changed; add an additional allocation instead.`
    );
  }
}

/**
 * Throws 400 on `field` when `participant` is settled and `nextShare` differs, when `nextShare` is below paid plus
 * pending requests, or when it raises a share that already has payment activity (extra amounts need a new allocation).
 */
export function assertShareEditable(participant: GuardParticipant, nextShare: Prisma.Decimal.Value, field: string) {
  const next = new Prisma.Decimal(nextShare);
  const current = participant.shareAmount;
  if (next.eq(current)) return;
  assertNotSettled(participant, field);
  const paid = participant.paidAmount;
  const pending = pendingRequestAmount(participant);
  if (next.lt(paid.plus(pending))) {
    throw fieldError(
      field,
      `${participant.participantName}'s share cannot be below what was paid plus pending settlement requests.`
    );
  }
  if (next.gt(current) && (paid.gt(0) || pending.gt(0))) {
    throw fieldError(
      field,
      `${participant.participantName}'s share already has payments or pending settlement requests; add an additional allocation for the extra amount.`
    );
  }
}

/** Throws 409 on `field` when an app user accepted the share; otherwise 400 unless the participant is not settled, has `paidAmount = 0` and no pending request. */
export function assertRemovable(participant: GuardParticipant, field: string) {
  if (holdsAcceptedShare(participant)) {
    const message = `Cannot remove ${participant.participantName}: ${reverseFirst}`;
    throw conflict(message, { issues: { formErrors: [], fieldErrors: { [field]: [message] } } });
  }
  assertNotSettled(participant, field);
  if (participant.paidAmount.gt(0) || pendingRequestAmount(participant).gt(0)) {
    throw fieldError(
      field,
      `Cannot remove ${participant.participantName}: they have payments or pending settlement requests.`
    );
  }
}

/**
 * Throws 400 on `executionCurrency` when `participant` has a payment or a settlement request whose amount is only
 * meaningful in the share's currency (pending, approved or reversed), naming what unblocks it.
 */
export function assertCurrencyMovable(participant: GuardParticipant & { currency: string }) {
  const has = (status: string) => participant.settlementRequests.some((request) => request.status === status);
  const blocked = (problem: string) => fieldError("executionCurrency", `${participant.participantName}'s share ${problem}`);
  if (participant.paidAmount.gt(0) || has("approved")) {
    throw blocked(`has payments in ${participant.currency}. Reverse the settlement first, then turn sharing off to change the currency.`);
  }
  if (has("pending")) {
    throw blocked(`has a pending settlement request in ${participant.currency}. Resolve it first, or turn sharing off to change the currency.`);
  }
  if (has("reversed")) {
    throw blocked(`has a reversed settlement recorded in ${participant.currency}. Turn sharing off to change the currency.`);
  }
}
