import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../currencies/services/read.service.js", () => ({ getExchangeRate: vi.fn() }));

const { getExchangeRate } = await import("../../../currencies/services/read.service.js");
const { getRecurringExpensesReport, MAX_RECURRING_TRANSACTIONS } = await import("../recurringExpenses.service.js");

const NOW = new Date("2026-11-20T12:00:00Z");
const dec = (n: number | string) => new Prisma.Decimal(n);

function series(name: string, amount: number, currency = "USD", shares: [string, number][] = []) {
  return ["2026-11-05", "2026-10-05", "2026-09-05"].map((date) => ({
    name,
    amount: dec(amount),
    executionCurrency: currency,
    date: new Date(`${date}T12:00:00Z`),
    category: { name: "Bills" },
    sharedExpense: shares.length
      ? { participants: shares.map(([acceptance, shareAmount]) => ({ acceptance, shareAmount: dec(shareAmount) })) }
      : null
  }));
}

const run = (query: { currency?: string; timeZone?: string } = {}) => getRecurringExpensesReport("u1", query, NOW);

describe("getRecurringExpensesReport", () => {
  beforeEach(() => {
    vi.mocked(getExchangeRate).mockReset();
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "usd" } as never);
    prismaMock.user.findUnique.mockResolvedValue({ timeZone: "UTC" } as never);
  });

  it("reads a bounded, newest-first year of the user's own expenses only", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([] as never);
    await run();

    expect(prismaMock.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: "u1",
          type: "expense",
          date: { gte: new Date("2025-11-20T12:00:00Z"), lt: new Date("2026-11-22T12:00:00Z") }
        },
        orderBy: { date: "desc" },
        take: MAX_RECURRING_TRANSACTIONS + 1
      })
    );
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
    expect(prismaMock.transaction.update).not.toHaveBeenCalled();
  });

  it("lists the series largest first with a monthly estimate", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([...series("Phone", 20), ...series("Rent", 500)] as never);

    await expect(run()).resolves.toEqual({
      currency: "USD",
      monthlyEstimate: 520,
      partial: false,
      truncated: false,
      items: [
        { name: "Rent", category: "Bills", currency: "USD", amount: 500, occurrences: 3, lastDate: "2026-11-05", inEstimate: true },
        { name: "Phone", category: "Bills", currency: "USD", amount: 20, occurrences: 3, lastDate: "2026-11-05", inEstimate: true }
      ]
    });
  });

  it("counts only the user's own share: accepted shares are subtracted, proposed and rejected ones are not", async () => {
    prismaMock.transaction.findMany.mockResolvedValue(
      series("Rent", 1000, "USD", [["accepted", 400], ["proposed", 100], ["rejected", 50]]) as never
    );
    await expect(run()).resolves.toMatchObject({ monthlyEstimate: 600, items: [{ amount: 600 }] });
  });

  it("converts other currencies at current rates and keeps an unconvertible item listed as partial", async () => {
    vi.mocked(getExchangeRate).mockImplementation(async (from) => {
      if (from === "EUR") return 1.5;
      throw new Error("no rate");
    });
    prismaMock.transaction.findMany.mockResolvedValue([...series("Host", 10, "EUR"), ...series("Odd", 7, "XYZ")] as never);

    await expect(run()).resolves.toMatchObject({
      monthlyEstimate: 15,
      partial: true,
      truncated: false,
      items: [
        { name: "Host", currency: "EUR", amount: 10, inEstimate: true },
        { name: "Odd", currency: "XYZ", amount: 7, inEstimate: false }
      ]
    });
  });

  it("says the result is partial when older history was not read", async () => {
    const filler = series("Once", 1)[0]!;
    prismaMock.transaction.findMany.mockResolvedValue([
      ...series("Rent", 500),
      ...Array.from({ length: MAX_RECURRING_TRANSACTIONS - 2 }, (_, i) => ({ ...filler, name: `n${i}` }))
    ] as never);

    await expect(run()).resolves.toMatchObject({ partial: true, truncated: true, monthlyEstimate: 500 });
  });
});
