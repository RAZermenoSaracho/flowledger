import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

const { chargedAmount, chargedSums } = await import("../chargedAmount.service.js");
const d = (value: string) => new Prisma.Decimal(value);

describe("chargedAmount", () => {
  const row = { amount: d("100"), executionCurrency: "USD", accountAmount: d("1700"), account: { currency: "MXN" } };

  it("counts the applied amount only in the account's currency", () => {
    expect(chargedAmount(row, "MXN")).toEqual({ amount: d("1700"), from: "MXN" });
    expect(chargedAmount(row, "EUR")).toEqual({ amount: d("100"), from: "USD" });
    expect(chargedAmount({ ...row, account: null }, "MXN")).toEqual({ amount: d("100"), from: "USD" });
  });
});

describe("chargedSums", () => {
  it("returns the applied total, in the target currency, for accounts held in it", async () => {
    vi.mocked(prismaMock.transaction.groupBy).mockResolvedValue([
      { executionCurrency: "USD", accountId: "mxn", _sum: { amount: d("100"), accountAmount: d("1700") } },
      { executionCurrency: "USD", accountId: "usd", _sum: { amount: d("5"), accountAmount: d("5") } },
      { executionCurrency: "USD", accountId: null, _sum: { amount: d("7"), accountAmount: null } }
    ] as never);
    prismaMock.account.findMany.mockResolvedValue([{ id: "mxn" }] as never);

    const rows = await chargedSums([], { userId: "u" }, "MXN");

    expect(rows.map((r) => [r.executionCurrency, r._sum.amount?.toString()])).toEqual([["MXN", "1700"], ["USD", "5"], ["USD", "7"]]);
    expect(prismaMock.account.findMany).toHaveBeenCalledWith({ where: { id: { in: ["mxn", "usd"] }, currency: "MXN" }, select: { id: true } });
  });
});
