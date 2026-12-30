import { Prisma } from "@prisma/client";
import { debtPosition, matchesDirection } from "./debtDirection.js";
import type { SharedExpenseOriginInput } from "../../shared-expenses/types/sharedExpenses.types.js";
import type { debtInclude } from "./debtInclude.js";

/** Amount still owed on a debt in its own currency, whichever way it runs (see `debtPosition`); exact `Decimal`. */
export function debtOutstanding(debt: {
  shareAmount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
}) {
  return debt.shareAmount.minus(debt.paidAmount).abs();
}

/** What a settlement with `sign` (see `settlementSign`) may still move on a debt, floored at 0. */
export function remainingToSettle(debt: { shareAmount: Prisma.Decimal; paidAmount: Prisma.Decimal }, sign: 1 | -1) {
  return Prisma.Decimal.max(0, debt.shareAmount.minus(debt.paidAmount).times(sign));
}

/** Sums a debt's pending settlement requests that still match its current debtor/creditor direction. */
export function pendingSettlementTotal(debt: {
  userId: string | null;
  shareAmount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  sharedExpense: SharedExpenseOriginInput & { ownerUserId: string };
  settlementRequests: {
    status: string;
    amount: Prisma.Decimal;
    debtorUserId: string;
    creditorUserId: string;
  }[];
}) {
  const direction = debtPosition(debt);
  if (!direction) return new Prisma.Decimal(0);

  return debt.settlementRequests
    .filter((request) => request.status === "pending" && matchesDirection(direction, request))
    .reduce((sum, request) => sum.plus(request.amount), new Prisma.Decimal(0));
}

/** Enriches a Prisma debt row (loaded via {@link debtInclude}) with resolved direction and outstanding/pending amounts for balance views. */
export function balanceDebt(
  debt: Prisma.SharedExpenseParticipantGetPayload<{
    include: typeof debtInclude;
  }>
) {
  const direction = debtPosition(debt);
  return {
    ...debt,
    debtorUserId: direction?.debtorUserId,
    creditorUserId: direction?.creditorUserId,
    outstandingAmount: debtOutstanding(debt),
    pendingSettlementAmount: pendingSettlementTotal(debt)
  };
}

/** Derives a participant's paid status; more paid than the share is `partial`, since the excess is still owed back. */
export function participantStatus(shareAmount: Prisma.Decimal.Value, paidAmount: Prisma.Decimal.Value) {
  const paid = new Prisma.Decimal(paidAmount);
  if (paid.eq(shareAmount)) return "paid";
  if (paid.gt(0)) return "partial";
  return "pending";
}

/** Joins a settlement's free-text note and payment info into a single display string. */
export function settlementNotes(input: {
  note: string | null;
  paymentInfo: string | null;
}) {
  return [
    input.note,
    input.paymentInfo ? `Payment info: ${input.paymentInfo}` : null
  ]
    .filter(Boolean)
    .join("\n");
}
