import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { deleteTransaction, deleteTransactionInTx } from "../delete.service.js";

/** Runs `$transaction` callbacks against a tx whose `transaction.findFirst` resolves to `found`. */
function mockTx(found: unknown) {
  const tx = {
    providerImportedTransaction: { findMany: vi.fn().mockResolvedValue([]) },
    notification: { deleteMany: vi.fn() },
    sharedExpense: { update: vi.fn(), findFirst: vi.fn().mockResolvedValue(null) },
    settlementRequest: { updateMany: vi.fn() },
    transactionCorrection: { create: vi.fn() },
    transaction: { findFirst: vi.fn().mockResolvedValue(found), delete: vi.fn() }
  };
  (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
  );
  return tx;
}

describe("deleteTransaction", () => {
  it("runs in a Serializable transaction and maps a serialization failure to 409", async () => {
    mockTx({ id: "txn-1", sharedExpense: null });
    await deleteTransaction("user-1", "txn-1");
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });

    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })
    );
    await expect(deleteTransaction("user-1", "txn-1")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("throws a 404 when not owned by the user", async () => {
    const tx = mockTx(null);

    await expect(deleteTransaction("user-1", "txn-1")).rejects.toThrow("Transaction not found");
    expect(tx.transaction.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "txn-1", userId: "user-1" } })
    );
    expect(tx.transaction.delete).not.toHaveBeenCalled();
  });

  it("appends a deletion correction row with the last financial values before deleting", async () => {
    const tx = mockTx({
      id: "txn-1",
      type: "transfer",
      amount: new Prisma.Decimal("100"),
      executionCurrency: "USD",
      accountId: "acc-usd",
      transferToAccountId: "acc-mxn",
      accountAmount: new Prisma.Decimal("100"),
      destinationAmount: new Prisma.Decimal("1712.5"),
      feeAmount: null,
      feeCurrency: null,
      date: new Date("2026-11-05T00:00:00.000Z"),
      sharedExpense: null
    });

    await deleteTransaction("user-1", "txn-1");

    expect(tx.transactionCorrection.create).toHaveBeenCalledWith({
      data: {
        transactionId: "txn-1",
        userId: "user-1",
        action: "delete",
        previous: {
          type: "transfer",
          amount: "100",
          executionCurrency: "USD",
          accountId: "acc-usd",
          transferToAccountId: "acc-mxn",
          accountAmount: "100",
          destinationAmount: "1712.5",
          feeAmount: null,
          feeCurrency: null,
          date: "2026-11-05T00:00:00.000Z",
          amountInPreferredCurrency: null,
          valueCurrency: null,
          isSettlement: null
        }
      }
    });
    expect(tx.transactionCorrection.create.mock.invocationCallOrder[0]!).toBeLessThan(
      tx.transaction.delete.mock.invocationCallOrder[0]!
    );
  });

  it("does not delete when the correction row cannot be written", async () => {
    const tx = mockTx({ id: "txn-1", sharedExpense: null });
    tx.transactionCorrection.create.mockRejectedValue(new Error("insert failed"));

    await expect(deleteTransaction("user-1", "txn-1")).rejects.toThrow("insert failed");
    expect(tx.transaction.delete).not.toHaveBeenCalled();
  });

  it("deletes a plain transaction and only the deleter's notifications about it", async () => {
    const tx = mockTx({ id: "txn-1", sharedExpense: null });

    await deleteTransaction("user-1", "txn-1");

    expect(tx.transaction.delete).toHaveBeenCalledWith({ where: { id: "txn-1" } });
    expect(tx.notification.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1", metadata: { path: ["transactionId"], equals: "txn-1" } }
    });
    expect(tx.sharedExpense.update).not.toHaveBeenCalled();
  });

  it("writes the origin snapshot on the linked shared expense instead of deleting it or touching shares", async () => {
    const tx = mockTx({
      id: "txn-1",
      type: "expense",
      executionCurrency: "MXN",
      groupId: "group-1",
      categoryId: "cat-1",
      sharedExpense: { id: "se-1" }
    });

    await deleteTransaction("user-1", "txn-1");

    expect(tx.sharedExpense.update).toHaveBeenCalledWith({
      where: { id: "se-1" },
      data: {
        originType: "expense",
        originCurrency: "MXN",
        originGroupId: "group-1",
        originCategoryId: "cat-1",
        originCardIncome: false,
        originTransactionDeletedAt: expect.any(Date)
      }
    });
    expect(tx.sharedExpense.update.mock.invocationCallOrder[0]!).toBeLessThan(tx.transaction.delete.mock.invocationCallOrder[0]!);
    expect(tx.transaction.delete).toHaveBeenCalledWith({ where: { id: "txn-1" } });
  });

  it("marks a settlement request that referenced the transaction once, keeping an earlier marker", async () => {
    const tx = mockTx({ id: "txn-1", sharedExpense: null });

    await deleteTransaction("user-1", "txn-1");

    expect(tx.settlementRequest.updateMany).toHaveBeenCalledWith({
      where: { OR: [{ debtorTransactionId: "txn-1" }, { creditorTransactionId: "txn-1" }], linkedTransactionDeletedAt: null },
      data: { linkedTransactionDeletedAt: expect.any(Date) }
    });
  });

  it.each([
    ["the snapshot write", (tx: ReturnType<typeof mockTx>) => tx.sharedExpense.update],
    ["the settlement marker", (tx: ReturnType<typeof mockTx>) => tx.settlementRequest.updateMany]
  ])("deletes nothing when %s fails", async (_label, pick) => {
    const tx = mockTx({ id: "txn-1", sharedExpense: { id: "se-1" } });
    pick(tx).mockRejectedValue(new Error("write failed"));

    await expect(deleteTransaction("user-1", "txn-1")).rejects.toThrow("write failed");
    expect(tx.transaction.delete).not.toHaveBeenCalled();
  });

  it("is never blocked by payments or settlements on the shared expense", async () => {
    const tx = mockTx({ id: "txn-1", sharedExpense: { id: "se-1" } });

    await expect(deleteTransaction("user-1", "txn-1")).resolves.toBeUndefined();
    expect(tx.transaction.delete).toHaveBeenCalledTimes(1);
  });
});

describe("deleteTransactionInTx", () => {
  it("deletes inside the caller's transaction without opening another one and scopes to the owner", async () => {
    const tx = mockTx({ id: "txn-1", sharedExpense: null });
    prismaMock.$transaction.mockClear();

    await deleteTransactionInTx(tx as never, "owner-1", "txn-1");

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(tx.transaction.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "txn-1", userId: "owner-1" } }));
    expect(tx.transactionCorrection.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: "owner-1", action: "delete" }) }));
    expect(tx.transaction.delete).toHaveBeenCalledWith({ where: { id: "txn-1" } });
  });

  it("throws 404 for a transaction owned by someone else", async () => {
    await expect(deleteTransactionInTx(mockTx(null) as never, "owner-1", "txn-1")).rejects.toMatchObject({ statusCode: 404 });
  });
});
