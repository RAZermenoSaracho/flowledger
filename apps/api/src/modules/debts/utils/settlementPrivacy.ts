import { redactGroupForNonMembers } from "../../shared-expenses/utils/groupVisibility.js";
import { isAppliedSettlement } from "./settlementApplied.js";
import { withoutHiddenSettlements } from "./settlementVisibility.js";

const DEBTOR_FIELDS = ["debtorAccountId", "debtorAccountAmount", "debtorCategoryId", "debtorTransactionId"] as const;
const CREDITOR_FIELDS = ["creditorAccountId", "creditorCategoryId", "creditorTransactionId"] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isSettlementRequestRow(value: Record<string, unknown>) {
  return "debtorUserId" in value && "creditorUserId" in value && "sharedExpenseParticipantId" in value;
}

/**
 * Deep-copies `value`, removing from every settlement request in it the ledger references (account, category,
 * transaction ids and the debtor's account amount) that belong to the other party. A party keeps its own side;
 * a viewer who is neither party keeps neither. Recurses only through arrays and plain objects, so `Decimal` and `Date` pass through.
 * The `*TransactionDeleted` flags are derived by callers before this runs and stay. `applied` (see `isAppliedSettlement`) and `direct` (approved with neither account, i.e. a direct settle; a legacy artifact with only a debtor account is not direct) are computed from the full row first, since clients can no longer derive it once the counterparty's account id is gone.
 */
export function withSettlementPrivacy<T>(value: T, viewerUserId: string): T {
  if (Array.isArray(value)) return value.map((item) => withSettlementPrivacy(item, viewerUserId)) as T;
  if (!isPlainObject(value)) return value;

  const copy: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) copy[key] = withSettlementPrivacy(child, viewerUserId);

  if (isSettlementRequestRow(copy)) {
    if (typeof copy.status === "string") {
      copy.applied = isAppliedSettlement({
        status: copy.status,
        debtorAccountId: (copy.debtorAccountId as string | null | undefined) ?? null,
        creditorAccountId: (copy.creditorAccountId as string | null | undefined) ?? null
      });
      copy.direct =
        copy.status === "approved" &&
        ((copy.debtorAccountId as string | null | undefined) ?? null) === null &&
        ((copy.creditorAccountId as string | null | undefined) ?? null) === null;
    }
    if (copy.debtorUserId !== viewerUserId) for (const field of DEBTOR_FIELDS) delete copy[field];
    if (copy.creditorUserId !== viewerUserId) for (const field of CREDITOR_FIELDS) delete copy[field];
  }
  return copy as T;
}

/**
 * The single projection for debt and settlement payloads returned to `viewerUserId`: hides the Group and the owner's
 * category ids from non-members (see `redactGroupForNonMembers`, which mutates, so pass freshly loaded data), applies
 * {@link withSettlementPrivacy}, then removes the settlements the viewer hid and every `hiddenBy*At` field. Every service that
 * returns settlement rows must go through this function, never `withSettlementPrivacy` directly.
 */
export async function projectDebtForViewer<T>(value: T, viewerUserId: string): Promise<T> {
  return withoutHiddenSettlements(withSettlementPrivacy(await redactGroupForNonMembers(viewerUserId, value), viewerUserId), viewerUserId);
}
