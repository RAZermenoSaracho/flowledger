import { describe, expect, it } from "vitest";
import { mockDeep } from "vitest-mock-extended";
import type { Prisma } from "@prisma/client";
import { verifyReversalTransaction } from "../reversalVerification.service.js";

const base = {
  debtorUserId: "debtor",
  creditorUserId: "creditor",
  debtorTransactionId: "dt",
  creditorTransactionId: "ct",
  debtorCategoryId: "dc",
  creditorCategoryId: "cc",
  debtorAccountId: "da",
  creditorAccountId: "ca",
  linkedTransactionDeletedAt: null
};
const consentAt = new Date("2024-01-01T00:00:00Z");

function arrange(owned: unknown, { corrections = 0, relations = 1 } = {}) {
  const tx = mockDeep<Prisma.TransactionClient>();
  tx.transaction.findFirst.mockResolvedValue(owned as never);
  tx.transactionCorrection.count.mockResolvedValue(corrections);
  tx.transactionRelation.count.mockResolvedValue(relations);
  return tx;
}

describe("verifyReversalTransaction", () => {
  it("reads the side's own transaction scoped to its owner and removes a clean consented one", async () => {
    const tx = arrange({ categoryId: "dc", updatedAt: consentAt, sharedExpense: null });
    const result = await verifyReversalTransaction(tx, base, "debtor", { consented: true, consentTxUpdatedAt: consentAt });
    expect(tx.transaction.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "dt", userId: "debtor" } }));
    expect(tx.transactionCorrection.count).toHaveBeenCalledWith({ where: { transactionId: "dt", userId: "debtor" } });
    expect(result).toEqual({ outcome: "removed", keepReason: null, transactionId: "dt" });
  });

  it("checks the settlement_payment relation in either direction only when both ids are set", async () => {
    const tx = arrange({ categoryId: "cc", updatedAt: consentAt, sharedExpense: null });
    await verifyReversalTransaction(tx, base, "creditor", { consented: true, consentTxUpdatedAt: consentAt });
    expect(tx.transactionRelation.count).toHaveBeenCalledWith({
      where: { relationType: "settlement_payment", OR: [{ transactionId: "dt", relatedTransactionId: "ct" }, { transactionId: "ct", relatedTransactionId: "dt" }] }
    });

    const other = arrange({ categoryId: "cc", updatedAt: consentAt, sharedExpense: null }, { relations: 0 });
    const skipped = await verifyReversalTransaction(other, { ...base, debtorTransactionId: null, linkedTransactionDeletedAt: new Date() }, "creditor", { consented: true, consentTxUpdatedAt: consentAt });
    expect(other.transactionRelation.count).not.toHaveBeenCalled();
    expect(skipped.outcome).toBe("removed");
  });

  it("keeps with the reason from the facts it loaded", async () => {
    expect((await verifyReversalTransaction(arrange({ categoryId: "dc", updatedAt: consentAt, sharedExpense: null }, { corrections: 1 }), base, "debtor", { consented: true, consentTxUpdatedAt: consentAt })).keepReason).toBe("corrected");
    expect((await verifyReversalTransaction(arrange({ categoryId: "dc", updatedAt: consentAt, sharedExpense: { id: "x" } }), base, "debtor", { consented: true, consentTxUpdatedAt: consentAt })).keepReason).toBe("shared_expense_attached");
    expect((await verifyReversalTransaction(arrange(null), base, "debtor", { consented: true, consentTxUpdatedAt: consentAt })).keepReason).toBe("link_mismatch");
  });

  it("reports already_deleted and not_applicable without loading anything", async () => {
    const tx = arrange(null);
    expect((await verifyReversalTransaction(tx, { ...base, debtorTransactionId: null, linkedTransactionDeletedAt: new Date() }, "debtor", { consented: false, consentTxUpdatedAt: null })).outcome).toBe("already_deleted");
    expect((await verifyReversalTransaction(tx, { ...base, debtorAccountId: null, creditorAccountId: null, debtorTransactionId: null, creditorTransactionId: null }, "creditor", { consented: true, consentTxUpdatedAt: consentAt })).outcome).toBe("not_applicable");
    expect(tx.transaction.findFirst).not.toHaveBeenCalled();
  });
});
