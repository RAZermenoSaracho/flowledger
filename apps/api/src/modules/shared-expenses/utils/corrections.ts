import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { conflict } from "../../../utils/httpError.js";
import type { GuardParticipant, ShareConsequence, ShareCorrection } from "../types/sharedExpenses.types.js";

/** Whether a share was cancelled. Checked before `status` everywhere: 0 paid of 0 is stored as `paid`. */
export function isCancelled(row: { shareAmount: Prisma.Decimal }) {
  return row.shareAmount.isZero();
}

/** The share's correction history, oldest first. */
export function correctionsOf(row: { corrections?: Prisma.JsonValue }) {
  return (Array.isArray(row.corrections) ? row.corrections : []) as unknown as ShareCorrection[];
}

/**
 * The most the participant ever accepted in the share's current currency. Up to it the owner may raise a corrected share
 * without asking again, and a payment requested before a lowering may still be approved.
 */
export function acceptedCeiling(row: {
  shareAmount: Prisma.Decimal;
  currency: string;
  acceptance: string;
  corrections?: Prisma.JsonValue;
}) {
  const history = correctionsOf(row);
  // What was accepted before money was waived no longer counts.
  const earlier = history
    .slice(Math.max(0, history.map((entry) => Boolean(entry.waived)).lastIndexOf(true)))
    .filter((entry) => entry.currency === row.currency)
    .map((entry) => new Prisma.Decimal(entry.ceiling));
  return Prisma.Decimal.max(row.acceptance === "accepted" ? row.shareAmount : 0, ...earlier);
}

/** Whether a share must stay, lowered or cancelled, instead of being removed: it was accepted, paid or has history. */
export function mustKeep(row: GuardParticipant) {
  return (
    (Boolean(row.userId) && row.acceptance === "accepted") ||
    row.paidAmount.gt(0) ||
    row.settlementRequests.length > 0 ||
    correctionsOf(row).length > 0
  );
}

/** The history with one more change appended, ready to store; `currency` is the one `to` and `paidTo` are in. */
export function appendCorrection(
  row: GuardParticipant,
  to: Prisma.Decimal,
  paidTo?: Prisma.Decimal,
  waived?: boolean,
  currency = row.currency
): Prisma.InputJsonValue {
  const moved = currency !== row.currency;
  const entry: ShareCorrection = {
    at: new Date().toISOString(),
    from: row.shareAmount.toFixed(),
    to: to.toFixed(),
    currency,
    ...(moved ? { fromCurrency: row.currency } : {}),
    // After a move only what was accepted in the new currency before counts.
    ceiling: (waived ? to : acceptedCeiling(moved ? { ...row, currency, acceptance: "proposed" } : row)).toFixed(),
    ...(waived ? { waived } : {}),
    ...(paidTo ? { paidFrom: row.paidAmount.toFixed(), paidTo: paidTo.toFixed() } : {})
  };
  return [...correctionsOf(row), entry] as unknown as Prisma.InputJsonValue;
}

/**
 * The consequence of lowering `row` to `to` (`null`: removing it), or of moving it to `to` in `toCurrency`, which always
 * counts since the amounts do not compare. `null` when nobody else is affected.
 */
export function consequenceOf(row: GuardParticipant, to: Prisma.Decimal | null, toCurrency?: string): ShareConsequence | null {
  if (to && !toCurrency && !to.lt(row.shareAmount)) return null;
  const pending = row.settlementRequests.filter((request) => request.status === "pending");
  const holds = Boolean(row.userId) && (row.acceptance === "accepted" || (to === null && row.acceptance === "proposed"));
  if (!holds && !row.paidAmount.gt(0) && pending.length === 0) return null;
  return {
    participantId: row.id,
    participantName: row.participantName,
    currency: row.currency,
    from: row.shareAmount.toFixed(),
    to: to ? to.toFixed() : null,
    ...(toCurrency ? { toCurrency } : {}),
    paid: row.paidAmount.toFixed(),
    acceptance: row.acceptance,
    pendingRequestIds: pending.map((request) => request.id).sort()
  };
}

/**
 * Throws 409 `confirmation_required` unless `confirm` is the hash of exactly these consequences. Call it inside the
 * Serializable transaction that writes, so a payment approved in between yields a new hash and nothing changes.
 */
export function assertConfirmed(consequences: (ShareConsequence | null)[], confirm: string | undefined) {
  const list = consequences.filter((item): item is ShareConsequence => item !== null);
  if (list.length === 0) return;
  list.sort((a, b) => a.participantId.localeCompare(b.participantId));
  const hash = createHash("sha256").update(JSON.stringify(list)).digest("hex");
  if (confirm !== hash) {
    throw conflict("This change affects what others owe. Confirm it to continue.", {
      code: "confirmation_required",
      consequences: list,
      confirm: hash
    });
  }
}
