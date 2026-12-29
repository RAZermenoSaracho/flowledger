import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../shareOffsets.service.js", () => ({ getShareEntries: vi.fn(async () => []) }));
vi.mock("../read.service.js", () => ({
  withEffectiveTimeZone: vi.fn(async (_userId: string, filters: object) => filters),
  resolveReportCurrency: vi.fn(async () => "MXN")
}));
vi.mock("../../../currencies/services/read.service.js", () => ({
  getDisplayRate: vi.fn(async () => ({ rate: "18.504", stale: false, asOf: null }))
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
    expect(result.total).toBe("12.21");
  });
});
