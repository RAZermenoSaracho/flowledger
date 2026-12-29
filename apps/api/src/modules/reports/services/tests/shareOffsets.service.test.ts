import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

const { getAcceptedShareRows, shareFields } = await import("../shareOffsets.service.js");

const money = (value: string) => new Prisma.Decimal(value);
const repays = (acceptance: "accepted" | "proposed", type: "expense" | "income" | null) => ({
  creditorSettlementRequest: {
    sharedExpenseParticipant: { acceptance, sharedExpense: { transaction: type ? { type } : null } }
  }
});

describe("getAcceptedShareRows", () => {
  it("buckets accepted shares of expenses by category and currency, exactly", async () => {
    const share = (amount: string, categoryId: string | null, executionCurrency = "MXN") => ({
      shareAmount: money(amount),
      sharedExpense: { transaction: { categoryId, executionCurrency } }
    });
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue(
      [share("0.1", "food"), share("0.2", "food"), share("5", "food", "USD"), share("7", null)] as never
    );

    const rows = await getAcceptedShareRows({ userId: "u" });

    expect(rows.map((row) => [row.expenseOffsetCategoryId, row.executionCurrency, row._sum.amount.toFixed()])).toEqual([
      ["food", "MXN", "0.3"],
      ["food", "USD", "5"],
      [null, "MXN", "7"]
    ]);
    expect(prismaMock.sharedExpenseParticipant.findMany.mock.calls[0]![0]!.where).toEqual({
      acceptance: "accepted",
      sharedExpense: { transaction: { is: { userId: "u", type: "expense" } } }
    });
  });
});

describe("shareFields", () => {
  it("deducts only from expenses", () => {
    const relations = { sharedExpense: { participants: [{ shareAmount: money("10") }, { shareAmount: money("5") }] } };
    expect(shareFields("expense", relations).acceptedShares.toFixed()).toBe("15");
    expect(shareFields("income", relations).acceptedShares.toFixed()).toBe("0");
  });

  it("is a repayment only for an accepted share of an expense that still exists", () => {
    expect(shareFields("income", repays("accepted", "expense")).repaysShare).toBe(true);
    expect(shareFields("income", repays("accepted", "income")).repaysShare).toBe(false);
    expect(shareFields("income", repays("accepted", null)).repaysShare).toBe(false);
    expect(shareFields("income", repays("proposed", "expense")).repaysShare).toBe(false);
    expect(shareFields("income", { creditorSettlementRequest: null }).repaysShare).toBe(false);
  });
});
