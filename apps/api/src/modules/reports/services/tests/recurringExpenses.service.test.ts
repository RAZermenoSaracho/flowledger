import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../currencies/services/read.service.js", () => ({ getDisplayRate: vi.fn() }));

const { getDisplayRate } = await import("../../../currencies/services/read.service.js");
const { getRecurringExpensesReport, MAX_RECURRING_TRANSACTIONS } = await import("../recurringExpenses.service.js");

const NOW = new Date("2026-11-20T12:00:00Z");
const dec = (n: number | string) => new Prisma.Decimal(n);

function series(name: string, amount: number, currency = "USD") {
  return ["2026-11-05", "2026-10-05", "2026-09-05"].map((date) => ({
    name,
    amount: dec(amount),
    executionCurrency: currency,
    date: new Date(`${date}T12:00:00Z`),
    category: { name: "Bills" },
  }));
}

const run = (query: { currency?: string; timeZone?: string } = {}) => getRecurringExpensesReport("u1", query, NOW);

describe("getRecurringExpensesReport", () => {
  beforeEach(() => {
    vi.mocked(getDisplayRate).mockReset();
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
          isSettlement: false,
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
      excluded: [],
      disclosures: [],
      items: [
        { name: "Rent", category: "Bills", currency: "USD", amount: 500, occurrences: 3, lastDate: "2026-11-05", inEstimate: true },
        { name: "Phone", category: "Bills", currency: "USD", amount: 20, occurrences: 3, lastDate: "2026-11-05", inEstimate: true }
      ]
    });
  });

  it("counts the full charge and does not read sharing data", async () => {
    prismaMock.transaction.findMany.mockResolvedValue(series("Rent", 1000) as never);
    await expect(run()).resolves.toMatchObject({ monthlyEstimate: 1000, items: [{ amount: 1000 }] });
    expect(prismaMock.transaction.findMany.mock.calls[0]![0]!.select).not.toHaveProperty("sharedExpense");
  });

  it("converts other currencies at current rates and keeps an unconvertible item listed as partial", async () => {
    vi.mocked(getDisplayRate).mockImplementation(async (from) => {
      return from === "EUR" ? { rate: 1.5, stale: true, asOf: new Date("2026-11-19T00:00:00Z") } : null;
    });
    prismaMock.transaction.findMany.mockResolvedValue([...series("Host", 10, "EUR"), ...series("Odd", 7, "XYZ")] as never);

    await expect(run()).resolves.toMatchObject({
      monthlyEstimate: 15,
      partial: true,
      truncated: false,
      excluded: ["XYZ"],
      disclosures: ["rates_missing", "stale_prices"],
      pricesAsOf: "2026-11-19T00:00:00.000Z",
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
