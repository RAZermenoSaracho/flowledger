import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

const { getAccountBreakdown } = await import("../breakdown.service.js");

const record = (id: string, type: string, amount: string, extra: object = {}) => ({
  id, name: id, type, date: new Date("2026-11-01"), amount: new Prisma.Decimal(amount), executionCurrency: "USD",
  accountId: "a", transferToAccountId: null, accountAmount: new Prisma.Decimal(amount), destinationAmount: null,
  feeAmount: null, feeCurrency: null, isSettlement: false, ...extra
});

describe("getAccountBreakdown", () => {
  it("names a record without an account amount and leaves it out of the balance, as the balance does", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "a", type: "checking", currency: "USD", initialBalance: new Prisma.Decimal(10) } as never);
    prismaMock.transaction.findMany.mockResolvedValue([
      record("kept", "expense", "4"),
      record("lost", "income", "7", { accountAmount: null })
    ] as never);

    const result = await getAccountBreakdown("u", "a");

    expect(result).toMatchObject({ total: "6", partial: true, uncounted: 1, disclosures: [] });
    expect(result.lines.find((line) => line.key === "moneyIn")).toMatchObject({
      subtotal: null,
      uncounted: 1,
      rows: [{ summed: null, counted: null, note: "No account amount recorded: not in the balance" }]
    });
    // Counted over all records, not only the listed page.
    const paged = await getAccountBreakdown("u", "a", 0);
    expect(paged).toMatchObject({ uncounted: 1 });
    expect(paged.lines.find((line) => line.key === "moneyIn")).toMatchObject({ uncounted: 1, rows: [] });
  });

  it("is not found for an account that is not the user's", async () => {
    prismaMock.account.findFirst.mockResolvedValue(null);
    await expect(getAccountBreakdown("u", "other")).rejects.toThrow("Account not found");
    expect(prismaMock.account.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "other", userId: "u" } }));
  });
});
