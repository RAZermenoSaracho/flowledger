import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { keepingBankBalances, loadOpeningBalanceChanges } from "../openingBalance.service.js";

const d = (value: string) => new Prisma.Decimal(value);
const at = (day: number) => new Date(Date.UTC(2026, 0, day));
const row = (date: Date) => ({
  transactionDate: date,
  transaction: { id: "t1", accountId: "a", transferToAccountId: null, type: "expense", accountAmount: d("50"), destinationAmount: null }
});

describe("openingBalance service", () => {
  it("absorbs a newly contained row into the opening balance and records it", async () => {
    prismaMock.providerImportedTransaction.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([row(at(1))] as never);
    prismaMock.providerAccount.findMany.mockResolvedValue([{ accountId: "a", balanceAsOf: at(2) }] as never);
    prismaMock.account.update.mockResolvedValue({ initialBalance: d("1050") } as never);
    const mutate = vi.fn().mockResolvedValue("done");

    await expect(keepingBankBalances(prismaMock, "user-1", ["t1"], "historical_import", mutate)).resolves.toBe("done");

    expect(prismaMock.account.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { initialBalance: { decrement: d("-50") } } })
    );
    expect(prismaMock.transactionCorrection.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        transactionId: "a",
        previous: { initialBalance: "1000" },
        corrected: { initialBalance: "1050", reason: "historical_import", transactionIds: ["t1"] }
      })
    });
  });

  it("leaves the opening balance alone for a row dated after the balance was fetched", async () => {
    prismaMock.providerImportedTransaction.findMany.mockResolvedValue([row(at(3))] as never);
    prismaMock.providerAccount.findMany.mockResolvedValue([{ accountId: "a", balanceAsOf: at(2) }] as never);

    await keepingBankBalances(prismaMock, "user-1", ["t1"], "transaction_edit", async () => null);

    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it("returns the recorded changes per account, scoped to the user", async () => {
    prismaMock.transactionCorrection.findMany.mockResolvedValue([
      { transactionId: "a", createdAt: at(1), previous: { initialBalance: "200" }, corrected: { initialBalance: "720", reason: "bank_link", transactionIds: [] } }
    ] as never);

    const changes = await loadOpeningBalanceChanges("user-1", ["a"]);

    expect(changes.get("a")).toEqual([{ at: at(1), reason: "bank_link", before: "200", after: "720", transactionIds: [] }]);
    expect(prismaMock.transactionCorrection.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1", transactionId: { in: ["a"] } },
      orderBy: { createdAt: "asc" }
    });
  });
});
