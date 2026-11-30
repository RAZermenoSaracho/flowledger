import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { withSettlementPrivacy } from "../settlementPrivacy.js";

const request = {
  id: "r1",
  sharedExpenseParticipantId: "p1",
  debtorUserId: "debtor",
  creditorUserId: "creditor",
  amount: new Prisma.Decimal("10"),
  debtorAccountId: "da",
  debtorAccountAmount: new Prisma.Decimal("200"),
  debtorCategoryId: "dc",
  debtorTransactionId: "dt",
  creditorAccountId: "ca",
  creditorCategoryId: "cc",
  creditorTransactionId: "ct",
  debtorTransactionDeleted: false,
  status: "approved"
};

describe("withSettlementPrivacy", () => {
  it("keeps the creditor's side and drops the debtor's for the creditor", () => {
    const result = withSettlementPrivacy(request, "creditor");
    expect(result).toMatchObject({ creditorAccountId: "ca", creditorCategoryId: "cc", creditorTransactionId: "ct" });
    expect(result).not.toHaveProperty("debtorAccountId");
    expect(result).not.toHaveProperty("debtorAccountAmount");
    expect(result).not.toHaveProperty("debtorCategoryId");
    expect(result).not.toHaveProperty("debtorTransactionId");
  });

  it("keeps the debtor's side and drops the creditor's for the debtor", () => {
    const result = withSettlementPrivacy(request, "debtor");
    expect(result).toMatchObject({ debtorAccountId: "da", debtorTransactionId: "dt" });
    expect(result).not.toHaveProperty("creditorAccountId");
    expect(result).not.toHaveProperty("creditorCategoryId");
    expect(result).not.toHaveProperty("creditorTransactionId");
  });

  it("drops both sides for a viewer who is neither party", () => {
    const result = withSettlementPrivacy(request, "other");
    expect(Object.keys(result).filter((key) => /Account|Category|TransactionId/.test(key))).toEqual([]);
  });

  it("recurses through nested debts and arrays, preserving Decimals, dates and flags", () => {
    const when = new Date();
    const debt = { id: "p1", paidAt: when, settlementRequests: [request], nested: { requests: [request] } };
    const result = withSettlementPrivacy(debt, "creditor");
    expect(result.paidAt).toBe(when);
    expect(result.settlementRequests[0]).not.toHaveProperty("debtorAccountId");
    expect(result.nested.requests[0]).not.toHaveProperty("debtorTransactionId");
    expect(result.settlementRequests[0]!.amount).toBeInstanceOf(Prisma.Decimal);
    expect(result.settlementRequests[0]!.debtorTransactionDeleted).toBe(false);
  });

  it("derives applied from the full row before stripping, so a legacy artifact stays distinguishable for the creditor", () => {
    expect(withSettlementPrivacy(request, "creditor")).toMatchObject({ applied: true });
    const artifact = { ...request, creditorAccountId: null };
    expect(withSettlementPrivacy(artifact, "creditor")).toMatchObject({ applied: false });
    expect(withSettlementPrivacy({ ...request, status: "pending" }, "creditor")).toMatchObject({ applied: false });
  });

  it("flags direct only for an approved row with neither account, never a legacy artifact or a real approval", () => {
    const direct = { ...request, debtorAccountId: null, creditorAccountId: null };
    expect(withSettlementPrivacy(direct, "creditor")).toMatchObject({ direct: true });
    expect(withSettlementPrivacy(direct, "debtor")).toMatchObject({ direct: true });
    expect(withSettlementPrivacy({ ...request, creditorAccountId: null }, "creditor")).toMatchObject({ direct: false });
    expect(withSettlementPrivacy({ ...request, debtorTransactionId: null, creditorTransactionId: null }, "debtor")).toMatchObject({ direct: false });
    expect(withSettlementPrivacy({ ...direct, status: "pending" }, "creditor")).toMatchObject({ direct: false });
  });

  it("does not mutate its input", () => {
    withSettlementPrivacy(request, "creditor");
    expect(request.debtorAccountId).toBe("da");
  });

  it("leaves non-request objects untouched", () => {
    const account = { id: "a", debtorAccountId: "keep", debtorUserId: "x" };
    expect(withSettlementPrivacy(account, "other")).toEqual(account);
  });
});
