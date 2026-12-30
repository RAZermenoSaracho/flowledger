import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

const { chargedAmount, chargedSums } = await import("../chargedAmount.service.js");
const d = (value: string) => new Prisma.Decimal(value);

describe("chargedAmount", () => {
  const row = { amount: d("100"), executionCurrency: "USD", accountAmount: d("1700"), account: { currency: "MXN" }, deletedAccountCurrency: null };

  it("counts the applied amount only in the account's currency", () => {
    expect(chargedAmount(row, "MXN")).toEqual({ amount: d("1700"), from: "MXN" });
    expect(chargedAmount(row, "EUR")).toEqual({ amount: d("100"), from: "USD" });
    expect(chargedAmount({ ...row, account: null }, "MXN")).toEqual({ amount: d("100"), from: "USD" });
  });
});

describe("chargedSums", () => {
  const bucket = (accountId: string | null, amount: string, accountAmount: string | null, executionCurrency = "USD") => ({
    executionCurrency,
    accountId,
    _sum: { amount: d(amount), accountAmount: accountAmount === null ? null : d(accountAmount) }
  });
  const run = () => chargedSums("u", [], { userId: "u" }, "MXN");
  const figures = async () => (await run()).map((r) => [r.executionCurrency, r._sum.amount?.toString()]);

  it("merges accounts into one row per currency, so conversion rounds once", async () => {
    vi.mocked(prismaMock.transaction.groupBy).mockResolvedValue([
      bucket("eur-1", "0.02", "1"),
      bucket("eur-2", "0.01", "2"),
      bucket(null, "7", null)
    ] as never);
    prismaMock.account.findMany.mockResolvedValue([] as never);

    expect(await figures()).toEqual([["USD", "7.03"]]);
    expect(prismaMock.account.findMany).toHaveBeenCalledWith({
      where: { userId: "u", id: { in: ["eur-1", "eur-2"] }, currency: "MXN" },
      select: { id: true }
    });
  });

  it("counts applied totals in the target currency and keeps rows without one in their own", async () => {
    vi.mocked(prismaMock.transaction.groupBy)
      .mockResolvedValueOnce([bucket("mxn", "110", "1700"), bucket("usd", "5", "5")] as never)
      .mockResolvedValueOnce([{ executionCurrency: "USD", accountId: "mxn", _sum: { amount: d("10") } }] as never);
    prismaMock.account.findMany.mockResolvedValue([{ id: "mxn" }] as never);

    expect(await figures()).toEqual([["MXN", "1700"], ["USD", "15"]]);
  });
});
