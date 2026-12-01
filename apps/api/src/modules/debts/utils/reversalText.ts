import type { SettlementReversalKeepReason, SettlementReversalOutcome } from "@flowledger/shared";

const KEEP_REASON_TEXT: Record<SettlementReversalKeepReason, string> = {
  not_consented: "you chose to keep it",
  link_mismatch: "it is no longer linked to this settlement",
  corrected: "it was edited after the settlement",
  category_changed: "its category was changed",
  shared_expense_attached: "it was turned into a shared expense",
  modified_after_consent: "it was edited after you agreed to remove it",
  relation_missing: "its link to the other person's transaction no longer exists"
};

/**
 * Plain-language sentence about one user's own settlement transaction after a reversal, for notifications and API responses.
 * Never contains ids.
 */
export function reversalOutcomeText(outcome: SettlementReversalOutcome | null, keepReason: SettlementReversalKeepReason | null): string {
  switch (outcome) {
    case "removed":
      return "Your transaction for this settlement was removed.";
    case "kept":
      return `Your transaction for this settlement was kept because ${keepReason ? KEEP_REASON_TEXT[keepReason] : "it could not be verified"}. Delete or adjust it yourself if needed.`;
    case "already_deleted":
      return "Your transaction for this settlement had already been deleted.";
    case "not_applicable":
      return "This settlement had no transactions to remove.";
    default:
      return "";
  }
}
