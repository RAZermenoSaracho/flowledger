import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../reports/services/read.service.js", () => ({ getCategoryTotals: vi.fn() }));

const { getCategoryTotals } = await import("../../../reports/services/read.service.js");
const { listCategoryBudgets } = await import("../budget.read.service.js");

const row = (categoryId: string, limit: string, currency = "MXN") => ({
  categoryId,
  monthlyBudget: new Prisma.Decimal(limit),
  monthlyBudgetCurrency: currency,
  category: { name: categoryId, color: null }
});

const totals = (spent: Record<string, string>) => ({
  rowTotals: new Map(Object.entries(spent).map(([id, value]) => [`expense:${id}`, new Prisma.Decimal(value)])),
  reimbursementsByCategoryId: new Map()
});

describe("listCategoryBudgets", () => {
  it("scopes by user, rounds percent down and totals one shared currency", async () => {
    prismaMock.categoryUser.findMany.mockResolvedValue([row("a", "300"), row("b", "100")] as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "mxn" } as never);
    vi.mocked(getCategoryTotals).mockResolvedValue(totals({ a: "299.999", b: "150" }) as never);

    const result = await listCategoryBudgets("user-1", "UTC");

    expect(prismaMock.categoryUser.findMany.mock.calls[0]![0]!.where).toMatchObject({ userId: "user-1" });
    expect(result.budgets.map((b) => b.percent.toString())).toEqual(["99.99", "150"]);
    expect(result.total!.spent).toBe("449.999");
    expect(result.total!.remaining).toBe("-49.999");
    expect(getCategoryTotals).toHaveBeenCalledTimes(1);
    expect(result.currency).toBe("MXN");
  });

  it("marks only the unconverted category partial and gives no total across currencies", async () => {
    prismaMock.categoryUser.findMany.mockResolvedValue([row("a", "10"), row("b", "10", "USD")] as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: null } as never);
    vi.mocked(getCategoryTotals).mockImplementation(async (_user, _filters, converter, gaps) => {
      if (converter.currency === "MXN") gaps!.unconverted.add("expense:a");
      return totals({}) as never;
    });

    const result = await listCategoryBudgets("user-1", "UTC");

    expect(result.budgets.map((b) => b.partial)).toEqual([true, false]);
    expect(result.budgets.map((b) => "note" in b)).toEqual([true, false]);
    expect(result.total).toBeNull();
  });

  it("discloses shares with an unknown date, on the affected line and the total", async () => {
    prismaMock.categoryUser.findMany.mockResolvedValue([row("a", "1000"), row("b", "1000")] as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "MXN" } as never);
    vi.mocked(getCategoryTotals).mockImplementation(async (_user, _filters, converter) => {
      converter.addUndated(new Prisma.Decimal("40"), "MXN", "a");
      return totals({}) as never;
    });

    const result = await listCategoryBudgets("u1", "UTC");
    const note = "Partial figure: shares with an unknown date are not included.";

    expect(result.undatedShares).toEqual(["40 MXN"]);
    expect(result.budgets[0]).toMatchObject({ partial: true, note });
    expect(result.budgets[1]).toMatchObject({ partial: false });
    expect(result.total).toMatchObject({ partial: true, note });
  });

  it("discloses them when there are no budgets", async () => {
    prismaMock.categoryUser.findMany.mockResolvedValue([] as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "MXN" } as never);
    vi.mocked(getCategoryTotals).mockImplementation(async (_user, _filters, converter) => {
      converter.addUndated(new Prisma.Decimal("40"), "MXN");
      return totals({}) as never;
    });

    expect(await listCategoryBudgets("u1", "UTC")).toMatchObject({ budgets: [], total: null, undatedShares: ["40 MXN"] });
  });

  it("says when a figure includes an outdated price", async () => {
    prismaMock.categoryUser.findMany.mockResolvedValue([row("a", "10"), row("b", "10")] as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "MXN" } as never);
    vi.mocked(getCategoryTotals).mockImplementation(async (_user, _filters, _converter, gaps) => {
      gaps!.outdated.add("expense:a");
      return totals({ a: "5" }) as never;
    });

    const result = await listCategoryBudgets("user-1", "UTC");

    const note = "Includes amounts converted with an outdated price.";
    expect(result.budgets.map((b) => ("note" in b ? b.note : null))).toEqual([note, null]);
    expect(result.total).toMatchObject({ partial: false, note });
  });
});
