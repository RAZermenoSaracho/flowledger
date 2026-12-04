import { describe, expect, it } from "vitest";
import {
  approveSettlementReversalSchema,
  batchSettlementApprovalSchema,
  batchSettlementRequestSchema,
  directSettlementSchema,
  requestSettlementReversalSchema,
  settlementReversalsQuerySchema,
  settlementApprovalPreviewQuerySchema,
  settlementApprovalSchema,
  settlementParamsSchema,
  settlementRequestSchema
} from "../debts.js";

describe("settlementRequestSchema", () => {
  const valid = { amount: "100", accountId: "acc-1", categoryId: "cat-1" };

  it("accepts a valid settlement request", () => {
    expect(settlementRequestSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects a zero amount", () => {
    expect(
      settlementRequestSchema.safeParse({ ...valid, amount: "0" }).success
    ).toBe(false);
  });

  it("rejects a negative amount", () => {
    expect(
      settlementRequestSchema.safeParse({ ...valid, amount: "-5" }).success
    ).toBe(false);
  });

  it("rejects a missing accountId", () => {
    const { accountId: _accountId, ...withoutAccount } = valid;
    expect(settlementRequestSchema.safeParse(withoutAccount).success).toBe(
      false
    );
  });
});

describe("directSettlementSchema", () => {
  it("accepts an empty object (note is optional)", () => {
    expect(directSettlementSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a null note", () => {
    expect(directSettlementSchema.safeParse({ note: null }).success).toBe(
      true
    );
  });
});

describe("settlementApprovalSchema", () => {
  it("accepts a valid approval", () => {
    expect(
      settlementApprovalSchema.safeParse({
        accountId: "acc-1",
        categoryId: "cat-1"
      }).success
    ).toBe(true);
  });

  it("rejects a missing categoryId", () => {
    expect(
      settlementApprovalSchema.safeParse({ accountId: "acc-1" }).success
    ).toBe(false);
  });
});

describe("batchSettlementApprovalSchema", () => {
  it("accepts a non-empty approvals array", () => {
    expect(
      batchSettlementApprovalSchema.safeParse({
        approvals: [
          { settlementRequestId: "sr-1", accountId: "acc-1", categoryId: "cat-1" }
        ]
      }).success
    ).toBe(true);
  });

  it("rejects an empty approvals array", () => {
    expect(
      batchSettlementApprovalSchema.safeParse({ approvals: [] }).success
    ).toBe(false);
  });
});

describe("batchSettlementRequestSchema", () => {
  it("accepts a non-empty requests array", () => {
    expect(
      batchSettlementRequestSchema.safeParse({
        requests: [
          { debtId: "debt-1", amount: "50", accountId: "acc-1", categoryId: "cat-1" }
        ]
      }).success
    ).toBe(true);
  });

  it("rejects an empty requests array", () => {
    expect(
      batchSettlementRequestSchema.safeParse({ requests: [] }).success
    ).toBe(false);
  });
});

describe("settlement accountAmount", () => {
  it("accepts an optional decimal-string accountAmount on request and approval", () => {
    expect(
      settlementRequestSchema.safeParse({
        amount: "10",
        accountAmount: "171.25",
        accountId: "acc-1",
        categoryId: "cat-1"
      }).success
    ).toBe(true);
    expect(
      settlementApprovalSchema.safeParse({
        accountId: "acc-1",
        categoryId: "cat-1",
        accountAmount: "171.25"
      }).success
    ).toBe(true);
  });

  it("rejects a numeric accountAmount and a numeric amount", () => {
    expect(
      settlementApprovalSchema.safeParse({ accountId: "a", categoryId: "c", accountAmount: 1.5 })
        .success
    ).toBe(false);
    expect(
      settlementRequestSchema.safeParse({ amount: 5, accountId: "a", categoryId: "c" }).success
    ).toBe(false);
  });
});

describe("settlementParamsSchema", () => {
  it("requires a non-empty id", () => {
    expect(settlementParamsSchema.safeParse({ id: "s1" }).success).toBe(true);
    expect(settlementParamsSchema.safeParse({ id: "" }).success).toBe(false);
  });
});

describe("settlementApprovalPreviewQuerySchema", () => {
  it("accepts an empty query so a half-filled form can preview", () => {
    expect(settlementApprovalPreviewQuerySchema.safeParse({}).success).toBe(true);
  });

  it("accepts the creditor's approval choices", () => {
    const parsed = settlementApprovalPreviewQuerySchema.safeParse({
      accountId: "a",
      accountAmount: "10.5",
      categoryId: "c",
      expenseOffsetCategoryId: "o"
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an empty id and a non-numeric amount", () => {
    expect(settlementApprovalPreviewQuerySchema.safeParse({ accountId: "" }).success).toBe(false);
    expect(settlementApprovalPreviewQuerySchema.safeParse({ accountAmount: "abc" }).success).toBe(false);
  });
});

describe("batch caps", () => {
  const approval = { settlementRequestId: "s", accountId: "a", categoryId: "c" };
  const request = { debtId: "d", amount: "1", accountId: "a", categoryId: "c" };

  it("accepts 50 entries and rejects 51", () => {
    expect(batchSettlementApprovalSchema.safeParse({ approvals: Array(50).fill(approval) }).success).toBe(true);
    expect(batchSettlementApprovalSchema.safeParse({ approvals: Array(51).fill(approval) }).success).toBe(false);
    expect(batchSettlementRequestSchema.safeParse({ requests: Array(50).fill(request) }).success).toBe(true);
    expect(batchSettlementRequestSchema.safeParse({ requests: Array(51).fill(request) }).success).toBe(false);
  });
});

describe("settlement reversal schemas", () => {
  it("requires an explicit removeMyTransaction choice and rejects unknown keys", () => {
    expect(requestSettlementReversalSchema.safeParse({}).success).toBe(false);
    expect(requestSettlementReversalSchema.safeParse({ removeMyTransaction: false }).success).toBe(true);
    expect(requestSettlementReversalSchema.safeParse({ removeMyTransaction: false, userId: "x" }).success).toBe(false);
  });

  it("requires the shown transaction version only when consenting", () => {
    expect(approveSettlementReversalSchema.safeParse({ removeMyTransaction: false }).success).toBe(true);
    expect(approveSettlementReversalSchema.safeParse({ removeMyTransaction: true }).success).toBe(false);
    expect(approveSettlementReversalSchema.safeParse({ removeMyTransaction: true, ownTransactionUpdatedAt: "2024-01-01T00:00:00.000Z" }).success).toBe(true);
    expect(approveSettlementReversalSchema.safeParse({ removeMyTransaction: true, ownTransactionUpdatedAt: "yesterday" }).success).toBe(false);
  });

  it("defaults the list page and validates the status filter", () => {
    expect(settlementReversalsQuerySchema.parse({})).toEqual({ page: 1 });
    expect(settlementReversalsQuerySchema.parse({ status: "voided", page: "2" })).toEqual({ status: "voided", page: 2 });
    expect(settlementReversalsQuerySchema.safeParse({ status: "nope" }).success).toBe(false);
    expect(settlementReversalsQuerySchema.safeParse({ page: "10000" }).success).toBe(true);
    expect(settlementReversalsQuerySchema.safeParse({ page: "10001" }).success).toBe(false);
    expect(settlementReversalsQuerySchema.safeParse({ page: "0" }).success).toBe(false);
  });
});
