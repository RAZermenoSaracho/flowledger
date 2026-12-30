import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../shareOffsets.service.js", () => ({ getShareEntries: vi.fn(async () => []) }));
vi.mock("../read.service.js", () => ({
  withEffectiveTimeZone: vi.fn(async (_userId: string, filters: object) => filters),
  resolveReportCurrency: vi.fn(async () => "MXN"),
  reportNotes: vi.fn(async (converter: { notes: () => object }) => converter.notes())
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
  it("converts each currency's sum once, so the subtotal is not the sum of rounded rows", async () => {
    prismaMock.transaction.findMany.mockResolvedValueOnce([record("a"), record("b")] as never).mockResolvedValueOnce([]);

    const result = await getCategoryRecords("u", { categoryId: "food" });

    const [expenses] = result.lines;
    expect(expenses!.rows.map((row) => row.counted)).toEqual(["6.11", "6.11"]);
    expect(expenses!.subtotal).toBe("12.21");
    // 6.11 + 6.11 is listed; the difference is named, not hidden.
    expect([expenses!.rounding, result.rounding]).toEqual(["-0.01", "0"]);
    expect(result.total).toBe("12.21");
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
});
