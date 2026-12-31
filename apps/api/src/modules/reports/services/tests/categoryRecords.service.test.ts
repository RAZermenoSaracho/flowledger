import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../shareOffsets.service.js", () => ({ getShareEntries: vi.fn(async () => []) }));
vi.mock("../read.service.js", () => ({
  withEffectiveTimeZone: vi.fn(async (_userId: string, filters: object) => filters),
  resolveReportCurrency: vi.fn(async () => "MXN"),
  reportNotes: vi.fn(async (converter: { notes: () => object }) => converter.notes()),
  // Another member's expense was valued with an outdated price; the viewer has none.
  getGroupCategoryTotals: vi.fn(async (_userId, _groupId, _filters, _converter, gaps: { outdated: Set<string> }) => {
    gaps.outdated.add("expense:food");
    return { rowTotals: new Map([["expense:food", new (await import("@prisma/client")).Prisma.Decimal(7)]]), reimbursementsByCategoryId: new Map() };
  })
}));
vi.mock("../../../categories/services/budget.read.service.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  groupTimeZone: vi.fn(async () => "UTC")
}));
vi.mock("../../../currencies/services/read.service.js", () => ({
  getDisplayRate: vi.fn(async (from: string) =>
    from === "GBP" ? null : { rate: "18.504", stale: from === "EUR", asOf: new Date("2026-11-01T00:00:00Z") }
  )
}));

const { getCategoryRecords } = await import("../categoryRecords.service.js");

const record = (id: string) => ({
  id,
  name: id,
  date: new Date("2026-12-01"),
  amount: new Prisma.Decimal("0.33"),
  executionCurrency: "USD",
  accountAmount: null,
  account: null
});

describe("getCategoryRecords", () => {
  // The last query lists settlement records.
  beforeEach(() => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(0);
  });

  it("converts each currency's sum once, so rows never add rounding", async () => {
    prismaMock.transaction.findMany.mockResolvedValueOnce([record("a"), record("b")] as never).mockResolvedValueOnce([]);

    const result = await getCategoryRecords("u", { categoryId: "food" });

    const [expenses] = result.lines;
    expect(expenses!.rows.map((row) => row.counted)).toEqual(["6.11", "6.11"]);
    expect(expenses!.subtotal).toBe("12.21");
    expect(expenses!.currencies).toEqual([expect.objectContaining({ currency: "USD", amount: "0.66", converted: "12.21", rate: "18.504" })]);
    expect([expenses!.rounding, result.rounding]).toEqual(["0", "0"]);
    expect(result.total).toBe("12.21");
  });

  it("keeps a thousand foreign rows within a cent", async () => {
    const rows = Array.from({ length: 1000 }, (_, n) => ({ ...record(`r${n}`), amount: new Prisma.Decimal("0.35"), executionCurrency: "EUR" }));
    prismaMock.transaction.findMany.mockResolvedValueOnce(rows as never).mockResolvedValueOnce([]);

    const result = await getCategoryRecords("u", { categoryId: "food", limit: 2 });

    expect(result.lines[0]).toMatchObject({ subtotal: "6476.4", rounding: "0", count: 1000, currencies: [expect.objectContaining({ amount: "350" })] });
  });

  it("never counts an unrated amount as zero and dates an outdated rate", async () => {
    const list = (...currencies: string[]) =>
      currencies.map((executionCurrency) => ({ ...record(executionCurrency), executionCurrency }));
    prismaMock.transaction.findMany.mockResolvedValueOnce(list("GBP") as never).mockResolvedValueOnce([]);
    const unknown = await getCategoryRecords("u", { categoryId: "food" });
    expect(unknown.lines[0]).toMatchObject({ subtotal: null, partial: true });
    expect(unknown.total).toBeNull();

    prismaMock.transaction.findMany.mockResolvedValueOnce(list("GBP", "EUR") as never).mockResolvedValueOnce([]);
    const known = await getCategoryRecords("u", { categoryId: "food" });
    expect(known.lines[0]).toMatchObject({ subtotal: "6.11", partial: true });
    expect(known).toMatchObject({ total: "6.11", partial: true, disclosures: ["rates_missing", "stale_prices"], pricesAsOf: "2026-11-01T00:00:00.000Z" });
    expect(known.lines[0]!.rows.find((row) => row.currency === "EUR")).toMatchObject({ outdated: true });
  });

  it("says a group figure uses an outdated price when only another member's record does, without dating it", async () => {
    prismaMock.category.findFirst.mockResolvedValue({ groupId: "g" } as never);
    prismaMock.group.findFirst.mockResolvedValue({ currency: "MXN" } as never);
    prismaMock.account.count.mockResolvedValue(0);
    prismaMock.transaction.count.mockResolvedValue(0);

    const result = await getCategoryRecords("u", { categoryId: "food", scope: "group" });

    expect(result).toMatchObject({ total: "7", disclosures: ["stale_prices"] });
    expect(result).not.toHaveProperty("pricesAsOf");
  });
});
