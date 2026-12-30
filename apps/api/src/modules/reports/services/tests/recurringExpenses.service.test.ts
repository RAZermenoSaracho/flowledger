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
    accountAmount: null,
    deletedAccountCurrency: null,
    account: null,
    sharedExpense: null,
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
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([]);
    prismaMock.category.findMany.mockResolvedValue([]);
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

  it("counts the payer's part: the charge less others' accepted shares", async () => {
    const shared = { participants: [{ shareAmount: dec(500), currency: "USD" }] };
    prismaMock.transaction.findMany.mockResolvedValue(series("Rent", 1000).map((row) => ({ ...row, sharedExpense: shared })) as never);
    await expect(run()).resolves.toMatchObject({ monthlyEstimate: 500, items: [{ amount: 500 }] });
    expect(prismaMock.transaction.findMany.mock.calls[0]![0]!.select).toMatchObject({
      sharedExpense: { select: { participants: { where: { acceptance: "accepted" } } } }
    });
  });

  it("lists nothing for an expense others' shares cover entirely", async () => {
    const shared = { participants: [{ shareAmount: dec(1000), currency: "USD" }] };
    prismaMock.transaction.findMany.mockResolvedValue(series("Rent", 1000).map((row) => ({ ...row, sharedExpense: shared })) as never);
    await expect(run()).resolves.toMatchObject({ monthlyEstimate: 0, items: [] });
  });

  it("counts an accepted share of another's expense, once, under the chosen category", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([] as never);
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValueOnce(
      ["2026-11-05", "2026-10-05", "2026-09-05"].map((date, index) => ({
        id: `p${index}`,
        shareAmount: dec(500),
        currency: "USD",
        categoryId: "c1",
        sharedExpense: { id: `s${index}`, title: "Rent", transaction: { type: "expense", date: new Date(`${date}T12:00:00Z`), expenseOffsetCategoryId: null } }
      })) as never
    );
    prismaMock.category.findMany.mockResolvedValue([{ id: "c1", name: "Home" }] as never);

    await expect(run()).resolves.toMatchObject({
      monthlyEstimate: 500,
      items: [{ name: "Rent", category: "Home", amount: 500, occurrences: 3 }]
    });
    expect(prismaMock.sharedExpenseParticipant.findMany.mock.calls[0]![0]!.where).toMatchObject({ userId: "u1", acceptance: "accepted" });
  });

  const theirs = (shares: [string, number][]) =>
    ["2026-11-05", "2026-10-05", "2026-09-05"].flatMap((date, month) =>
      shares.map(([currency, amount], index) => ({
        id: `p${month}-${index}`,
        shareAmount: dec(amount),
        currency,
        categoryId: null,
        sharedExpense: { id: `s${month}`, title: "Rent", transaction: { type: "expense", date: new Date(`${date}T12:00:00Z`), expenseOffsetCategoryId: null } }
      }))
    );

  it.each([[400, 100], [250, 250]])("sums one record's allocations of %i and %i into one charge", async (first, second) => {
    prismaMock.transaction.findMany.mockResolvedValue([] as never);
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValueOnce(theirs([["USD", first], ["USD", second]]) as never);

    await expect(run()).resolves.toMatchObject({ monthlyEstimate: 500, items: [{ amount: 500, occurrences: 3 }] });
  });

  const rents = (covered: number[]) =>
    series("Rent", 1000).map((row, index) => ({
      ...row,
      sharedExpense: { participants: covered[index] ? [{ shareAmount: dec(covered[index]!), currency: "USD" }] : [] }
    }));

  it("keeps the payer's series when one month was not accepted, showing the latest net part", async () => {
    prismaMock.transaction.findMany.mockResolvedValue(rents([500, 0, 500]) as never);
    await expect(run()).resolves.toMatchObject({ monthlyEstimate: 500, items: [{ amount: 500, occurrences: 3 }] });
  });

  it("shows the previous net part when only the latest charge is fully covered", async () => {
    prismaMock.transaction.findMany.mockResolvedValue(rents([1000, 500, 500]) as never);
    await expect(run()).resolves.toMatchObject({ monthlyEstimate: 500, items: [{ amount: 500, occurrences: 3, lastDate: "2026-11-05" }] });
  });

  it("lists nothing when the latest two charges are fully covered", async () => {
    prismaMock.transaction.findMany.mockResolvedValue(rents([1000, 1000, 500]) as never);
    await expect(run()).resolves.toMatchObject({ monthlyEstimate: 0, items: [] });
  });

  it("asks only for shares of expenses, so a removed income's unknown date marks nothing", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([] as never);
    await run();

    for (const [args] of prismaMock.sharedExpenseParticipant.findMany.mock.calls) {
      expect(JSON.stringify(args!.where)).toContain('"originType":"expense"');
    }
  });

  it("values a foreign charge at the applied account amount, less the share in the same proportion", async () => {
    const rows = series("Host", 100, "EUR").map((row) => ({
      ...row,
      accountAmount: dec(2000),
      account: { currency: "USD" },
      sharedExpense: { participants: [{ shareAmount: dec(25), currency: "EUR" }] }
    }));
    prismaMock.transaction.findMany.mockResolvedValue(rows as never);

    await expect(run()).resolves.toMatchObject({ monthlyEstimate: 1500, partial: false, items: [{ currency: "EUR", amount: 75 }] });
    expect(getDisplayRate).not.toHaveBeenCalled();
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
