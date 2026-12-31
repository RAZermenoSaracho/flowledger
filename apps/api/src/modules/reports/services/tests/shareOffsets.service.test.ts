import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import type { DisplayConverter } from "../../../currencies/utils/displayConverter.js";
import { createDisplayConverter } from "../../../currencies/utils/displayConverter.js";

const { getAcceptedShareRows, shareAmounts } = await import("../shareOffsets.service.js");

const money = (value: string) => new Prisma.Decimal(value);
/** MXN is the target, USD is 20 MXN, anything else has no rate. */
const converter = {
  currency: "MXN",
  convert: async (amount: Prisma.Decimal, from: string) => ({
    value: from === "MXN" ? amount : from === "USD" ? amount.times(20) : null
  })
} as unknown as DisplayConverter;
describe("getAcceptedShareRows", () => {
  const share = (amount: string, type: string, categoryId: string | null, currency = "MXN") => ({
    shareAmount: money(amount),
    currency,
    categoryId,
    sharedExpense: { transaction: { type, categoryId, date: new Date("2026-03-01") } }
  });

  it("adds others' shares of own records and negates the user's own shares of other people's, per type", async () => {
    prismaMock.sharedExpenseParticipant.findMany
      .mockResolvedValueOnce(
        [share("0.1", "expense", "food"), share("0.2", "expense", "food"), share("5", "expense", "food", "USD"), share("9", "income", "pay")] as never
      )
      .mockResolvedValueOnce([share("7", "expense", null)] as never);

    const { expense, income } = await getAcceptedShareRows({ userId: "u", isSettlement: false }, createDisplayConverter("MXN"));

    expect(expense.map((row) => [row.expenseOffsetCategoryId, row.executionCurrency, row._sum.amount.toFixed()])).toEqual([
      ["food", "MXN", "0.3"],
      ["food", "USD", "5"],
      [null, "MXN", "-7"]
    ]);
    expect(income.map((row) => [row.categoryId, row._sum.amount.toFixed()])).toEqual([["pay", "9"]]);
    expect(prismaMock.sharedExpenseParticipant.findMany.mock.calls[1]![0]!.where).toEqual({
      acceptance: "accepted",
      userId: "u",
      categoryId: undefined,
      OR: [
        { sharedExpense: { ownerUserId: { not: "u" }, transaction: { is: expect.objectContaining({ isSettlement: false }) } } },
        { sharedExpense: expect.objectContaining({ transactionId: null, ownerUserId: { not: "u" } }) }
      ]
    });
  });
});

describe("shareAmounts", () => {
  const record = { amount: money("100"), executionCurrency: "MXN", deletedAccountCurrency: null };
  it("converts each share from its own currency and leaves out one with no rate", async () => {
    const participants = [
      { shareAmount: money("10"), currency: "MXN" },
      { shareAmount: money("5"), currency: "USD" },
      { shareAmount: money("1"), currency: "XXX" }
    ];
    expect((await shareAmounts({ ...record, sharedExpense: { participants } }, converter)).toFixed()).toBe("110");
    expect((await shareAmounts({ ...record, sharedExpense: null }, converter)).toFixed()).toBe("0");
  });
});
