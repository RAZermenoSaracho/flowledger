import { Prisma } from "@prisma/client";
import { badRequest } from "../../../utils/httpError.js";
import type { GuardParticipant } from "../types/sharedExpenses.types.js";
import { acceptedCeiling } from "./corrections.js";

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

/**
 * Throws 400 on `type` when the transaction type changes (expense/income flip or to transfer) while a payment or a
 * settlement that was not reversed or closed exists: its sign is read from the current type.
 */
export function assertTypeChangeAllowed(participants: GuardParticipant[], previousType: string, nextType: string) {
  if (previousType === nextType) return;
  const blocking = participants.find(
    (participant) =>
      participant.paidAmount.gt(0) ||
      participant.settlementRequests.some((request) => request.status === "pending" || request.status === "approved")
  );
  if (blocking) {
    throw fieldError(
      "type",
      `Cannot change the transaction type: ${blocking.participantName} has payments or settlements. Reverse or withdraw them first.`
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
 * Guards a new share amount. Lowering is free, except that an income-origin share (the owner pays the participant) never
 * goes below what was paid plus requested. A share with payment activity is not raised above what was accepted: the extra
 * needs a new allocation.
 */
export function assertShareEditable(participant: GuardParticipant, nextShare: Prisma.Decimal, field: string, type: string) {
  const current = participant.shareAmount;
  if (nextShare.eq(current)) return;
  const paid = participant.paidAmount;
  const pending = pendingRequestAmount(participant);
  if (type === "income" && nextShare.lt(current) && nextShare.lt(paid.plus(pending))) {
    throw fieldError(
      field,
      `${participant.participantName}'s share cannot be below what was paid plus pending settlement requests.`
    );
  }
  if (nextShare.gt(current) && nextShare.gt(acceptedCeiling(participant)) && (paid.gt(0) || pending.gt(0))) {
    throw fieldError(
      field,
      `${participant.participantName}'s share already has payments or pending settlement requests; add an additional allocation for the extra amount.`
    );
  }
}

/** Whether money is recorded on the share, so it stays in its currency: a payment or a pending, approved or reversed request. */
export function hasMoneyRecorded(participant: GuardParticipant) {
  return (
    participant.paidAmount.gt(0) ||
    participant.settlementRequests.some((request) => ["pending", "approved", "reversed"].includes(request.status))
  );
}

/** Throws 400 on `executionCurrency` when {@link hasMoneyRecorded}. */
export function assertCurrencyMovable(participant: GuardParticipant) {
  if (hasMoneyRecorded(participant)) {
    throw fieldError(
      "executionCurrency",
      "This expense already has payments or settlement requests, so its currency can't be changed. Record a new expense in the right currency."
    );
  }
}
