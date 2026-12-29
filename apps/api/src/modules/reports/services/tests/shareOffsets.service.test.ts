import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import type { DisplayConverter } from "../../../currencies/utils/displayConverter.js";

const { getAcceptedShareRows, getRepayments, shareAmounts } = await import("../shareOffsets.service.js");

const money = (value: string) => new Prisma.Decimal(value);
/** MXN is the target, USD is 20 MXN, anything else has no rate. */
const converter = {
  convert: async (amount: Prisma.Decimal, from: string) => ({
    value: from === "MXN" ? amount : from === "USD" ? amount.times(20) : null
  })
} as unknown as DisplayConverter;
const settlement = (amount: string, type: "expense" | "income" | null, currency = "MXN") => ({
  amount: money(amount),
  sharedExpenseParticipant: { currency, sharedExpense: { transaction: type ? { type } : null } }
});

describe("getAcceptedShareRows", () => {
  it("buckets accepted shares by the expense's category and the share's currency, exactly", async () => {
    const share = (amount: string, categoryId: string | null, currency = "MXN") => ({
      shareAmount: money(amount),
      currency,
      sharedExpense: { transaction: { categoryId } }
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

describe("shareAmounts", () => {
  const amounts = async (type: string, relations: Parameters<typeof shareAmounts>[1], amount = "5000") => {
    const { acceptedShares, repaidAmount } = await shareAmounts(type, relations, money(amount), converter);
    return [acceptedShares.toFixed(), repaidAmount?.toFixed()];
  };

  it("converts each share from its own currency and deducts only from expenses", async () => {
    const relations = {
      sharedExpense: {
        participants: [
          { shareAmount: money("10"), currency: "MXN" },
          { shareAmount: money("5"), currency: "USD" },
          { shareAmount: money("1"), currency: "XXX" }
        ]
      }
    };
    expect(await amounts("expense", relations)).toEqual(["110", undefined]);
    expect(await amounts("income", relations)).toEqual(["0", undefined]);
  });

  it("holds back at most the settled amount, and only while the shared expense exists", async () => {
    expect(await amounts("income", { creditorSettlementRequest: settlement("1000", "expense") })).toEqual(["0", "1000"]);
    expect(await amounts("income", { creditorSettlementRequest: settlement("1000", "expense") }, "600")).toEqual(["0", "600"]);
    expect(await amounts("income", { creditorSettlementRequest: settlement("10", "expense", "XXX") })).toEqual(["0", "5000"]);
    expect(await amounts("income", { creditorSettlementRequest: settlement("1000", "income") })).toEqual(["0", undefined]);
    expect(await amounts("income", { creditorSettlementRequest: settlement("1000", null) })).toEqual(["0", undefined]);
  });
});

describe("getRepayments", () => {
  it("splits each settlement income into the excluded part and the excess, skipping those with no rate", async () => {
    const row = (amount: string, executionCurrency = "MXN") => ({
      ...settlement("1000", "expense"),
      creditorTransaction: { categoryId: "salary", amount: money(amount), executionCurrency }
    });
    prismaMock.settlementRequest.findMany.mockResolvedValue([row("5000"), row("1", "XXX")] as never);

    const rows = await getRepayments({ userId: "u" }, converter);

    expect(rows.map(({ categoryId, excluded, excess }) => [categoryId, excluded.toFixed(), excess.toFixed()])).toEqual([
      ["salary", "1000", "4000"]
    ]);
  });
});
