import type { SettlementReversalKeepReason, SettlementReversalOutcome } from "@flowledger/shared";

/** Everything the removal rule needs to know about one side's settlement transaction, read inside the approval transaction. */
export type ReversalSideFacts = {
  /** Direct settlements never created transactions. */
  direct: boolean;
  /** The side's transaction id on the settlement request (null once that transaction was deleted). */
  linkedTransactionId: string | null;
  /** Whether either side's linked transaction was deleted before (`linkedTransactionDeletedAt`). */
  linkedTransactionDeleted: boolean;
  /** The transaction row owned by this side's user, or null when missing or owned by someone else. */
  ownedTransaction: { categoryId: string | null; updatedAt: Date } | null;
  expectedCategoryId: string | null;
  hasCorrection: boolean;
  hasSharedExpense: boolean;
  consented: boolean;
  consentTxUpdatedAt: Date | null;
  /** True when both ids on the request are non-null, so the `settlement_payment` relation pair is required. */
  relationRequired: boolean;
  relationExists: boolean;
};

/** The decision for one side: `remove` is set only for `removed` outcomes. */
export type ReversalSideDecision = {
  outcome: SettlementReversalOutcome;
  keepReason: SettlementReversalKeepReason | null;
};

/**
 * Pure removal rule: an own settlement transaction is removed only when every check holds; otherwise it is kept with the
 * first failing reason, in the order `link_mismatch`, `corrected`, `category_changed`, `shared_expense_attached`,
 * `modified_after_consent`, `relation_missing`, `not_consented`. A side whose transaction was already deleted is
 * `already_deleted`, and a direct settlement is `not_applicable`.
 */
export function decideReversalSide(facts: ReversalSideFacts): ReversalSideDecision {
  const keep = (keepReason: SettlementReversalKeepReason): ReversalSideDecision => ({ outcome: "kept", keepReason });
  if (facts.direct) return { outcome: "not_applicable", keepReason: null };
  if (facts.linkedTransactionId === null) {
    return facts.linkedTransactionDeleted ? { outcome: "already_deleted", keepReason: null } : keep("link_mismatch");
  }
  if (!facts.ownedTransaction) return keep("link_mismatch");
  if (facts.hasCorrection) return keep("corrected");
  if (facts.ownedTransaction.categoryId !== facts.expectedCategoryId) return keep("category_changed");
  if (facts.hasSharedExpense) return keep("shared_expense_attached");
  if (
    facts.consented &&
    (!facts.consentTxUpdatedAt || facts.ownedTransaction.updatedAt.getTime() !== facts.consentTxUpdatedAt.getTime())
  ) {
    return keep("modified_after_consent");
  }
  if (facts.relationRequired && !facts.relationExists) return keep("relation_missing");
  if (!facts.consented) return keep("not_consented");
  return { outcome: "removed", keepReason: null };
}
