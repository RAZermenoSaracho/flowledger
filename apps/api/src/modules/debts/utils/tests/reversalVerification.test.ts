import { describe, expect, it } from "vitest";
import { decideReversalSide, type ReversalSideFacts } from "../reversalVerification.js";

const consentAt = new Date("2024-01-01T00:00:00Z");
const clean: ReversalSideFacts = {
  direct: false,
  linkedTransactionId: "t1",
  linkedTransactionDeleted: false,
  ownedTransaction: { categoryId: "c1", updatedAt: consentAt },
  expectedCategoryId: "c1",
  hasCorrection: false,
  hasSharedExpense: false,
  consented: true,
  consentTxUpdatedAt: consentAt,
  relationRequired: true,
  relationExists: true
};

describe("decideReversalSide", () => {
  it("removes a consented, untouched, linked transaction", () => {
    expect(decideReversalSide(clean)).toEqual({ outcome: "removed", keepReason: null });
  });

  it.each<[string, Partial<ReversalSideFacts>, string]>([
    ["link missing without a deletion marker", { linkedTransactionId: null }, "link_mismatch"],
    ["transaction missing or owned by someone else", { ownedTransaction: null }, "link_mismatch"],
    ["a correction row exists", { hasCorrection: true }, "corrected"],
    ["category differs from the stored one", { ownedTransaction: { categoryId: "other", updatedAt: consentAt } }, "category_changed"],
    ["a shared expense is attached", { hasSharedExpense: true }, "shared_expense_attached"],
    ["edited after consent (notes only)", { ownedTransaction: { categoryId: "c1", updatedAt: new Date("2024-02-01T00:00:00Z") } }, "modified_after_consent"],
    ["consent without a snapshot", { consentTxUpdatedAt: null }, "modified_after_consent"],
    ["both ids set but the relation is gone", { relationExists: false }, "relation_missing"],
    ["owner did not consent", { consented: false, consentTxUpdatedAt: null }, "not_consented"]
  ])("keeps the transaction when %s", (_label, change, reason) => {
    expect(decideReversalSide({ ...clean, ...change })).toEqual({ outcome: "kept", keepReason: reason });
  });

  it("reports the first failing reason in the specified order", () => {
    const all = { ...clean, hasCorrection: true, hasSharedExpense: true, relationExists: false, consented: false, consentTxUpdatedAt: null };
    expect(decideReversalSide(all).keepReason).toBe("corrected");
    expect(decideReversalSide({ ...all, hasCorrection: false }).keepReason).toBe("shared_expense_attached");
    expect(decideReversalSide({ ...all, hasCorrection: false, hasSharedExpense: false }).keepReason).toBe("relation_missing");
  });

  it("does not report modified_after_consent when the owner never consented", () => {
    const edited = { categoryId: "c1", updatedAt: new Date("2024-03-01T00:00:00Z") };
    expect(decideReversalSide({ ...clean, consented: false, consentTxUpdatedAt: null, ownedTransaction: edited }).keepReason).toBe("not_consented");
  });

  it("skips the relation check when the counterpart id is null and still removes", () => {
    expect(decideReversalSide({ ...clean, relationRequired: false, relationExists: false })).toEqual({ outcome: "removed", keepReason: null });
  });

  it("reports already_deleted for a deleted link and not_applicable for direct settlements", () => {
    expect(decideReversalSide({ ...clean, linkedTransactionId: null, linkedTransactionDeleted: true })).toEqual({ outcome: "already_deleted", keepReason: null });
    expect(decideReversalSide({ ...clean, direct: true, linkedTransactionId: null })).toEqual({ outcome: "not_applicable", keepReason: null });
  });
});
