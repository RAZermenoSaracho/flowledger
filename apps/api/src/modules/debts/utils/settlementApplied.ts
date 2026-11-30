import type { Prisma } from "@prisma/client";

type AppliedFields = {
  status: string;
  debtorAccountId: string | null;
  creditorAccountId: string | null;
};

/**
 * Prisma `where` fragment matching applied settlement requests; keep in lockstep with {@link isAppliedSettlement}.
 * Approval always sets `creditorAccountId` together with the `paidAmount` change, and direct settle writes both accounts null.
 */
export const appliedSettlementWhere = {
  status: "approved",
  OR: [{ creditorAccountId: { not: null } }, { debtorAccountId: null, creditorAccountId: null }]
} satisfies Prisma.SettlementRequestWhereInput;

/**
 * Whether an approved request actually moved `paidAmount`: approved with a creditor account (even when its transactions were
 * later deleted), or approved with no accounts at all (direct settle). Approved with only a debtor account is a legacy
 * artifact of the old pending-flip that never changed `paidAmount`, so it is not applied.
 */
export function isAppliedSettlement(request: AppliedFields) {
  if (request.status !== "approved") return false;
  return request.creditorAccountId !== null || request.debtorAccountId === null;
}
