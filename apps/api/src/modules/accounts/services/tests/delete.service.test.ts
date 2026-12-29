import { ACCOUNT_DELETE_CONFIRMATION_REQUIRED_MESSAGE } from "@flowledger/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { deleteAccount } from "../delete.service.js";

function mockCounts(transactions: number, holdings: number) {
  prismaMock.transaction.count.mockResolvedValue(transactions);
  prismaMock.holding.count.mockResolvedValue(holdings);
}

describe("deleteAccount", () => {
  beforeEach(() => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
  });

  it("deletes an unreferenced account without confirmation", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1" } as never);
    prismaMock.account.delete.mockResolvedValue({} as never);
    mockCounts(0, 0);

    await deleteAccount("user-1", "acc-1");

    expect(prismaMock.account.findFirst).toHaveBeenCalledWith({
      where: { id: "acc-1", userId: "user-1" },
      select: { id: true, type: true }
    });
    expect(prismaMock.transaction.count).toHaveBeenCalledWith({
      where: { OR: [{ accountId: "acc-1" }, { transferToAccountId: "acc-1" }] }
    });
    expect(prismaMock.account.delete).toHaveBeenCalledWith({ where: { id: "acc-1" } });
  });

  it("refuses with 409 and the counts when references exist and the delete is unconfirmed", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1" } as never);
    mockCounts(3, 2);

    await expect(deleteAccount("user-1", "acc-1")).rejects.toMatchObject({
      statusCode: 409,
      message: ACCOUNT_DELETE_CONFIRMATION_REQUIRED_MESSAGE,
      details: { transactionCount: 3, holdingCount: 2 }
    });
    expect(prismaMock.account.delete).not.toHaveBeenCalled();
  });

  it("refuses when only holdings reference the account", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1" } as never);
    mockCounts(0, 1);

    await expect(deleteAccount("user-1", "acc-1")).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.account.delete).not.toHaveBeenCalled();
  });

  it("deletes a referenced account when confirmed", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1" } as never);
    prismaMock.account.delete.mockResolvedValue({} as never);
    mockCounts(3, 2);

    await deleteAccount("user-1", "acc-1", true);

    expect(prismaMock.account.delete).toHaveBeenCalledWith({ where: { id: "acc-1" } });
  });

  it.each([
    ["credit_card", {}, { fromDeletedCard: true }],
    ["checking", { creditCardKind: { not: null } }, { creditCardKind: null }]
  ])("marks the income of a deleted %s account, keeping updatedAt on settlement rows", async (type, matched, data) => {
    const updatedAt = new Date("2026-01-02T00:00:00Z");
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", type } as never);
    prismaMock.account.delete.mockResolvedValue({} as never);
    prismaMock.transaction.findMany.mockResolvedValue([{ id: "t1", updatedAt }] as never);
    mockCounts(3, 0);

    await deleteAccount("user-1", "acc-1", true);

    const income = { userId: "user-1", accountId: "acc-1", type: "income", ...matched };
    expect(prismaMock.transaction.findMany).toHaveBeenCalledWith({
      where: { ...income, OR: [{ debtorSettlementRequest: { isNot: null } }, { creditorSettlementRequest: { isNot: null } }] },
      select: { id: true, updatedAt: true }
    });
    expect(prismaMock.transaction.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { ...data, updatedAt } });
    expect(prismaMock.transaction.updateMany).toHaveBeenCalledWith({
      where: { ...income, debtorSettlementRequest: { is: null }, creditorSettlementRequest: { is: null } },
      data
    });
  });

  it("throws a 404 when the account isn't owned by the user, even when confirmed", async () => {
    prismaMock.account.findFirst.mockResolvedValue(null);

    await expect(deleteAccount("user-1", "not-mine", true)).rejects.toThrow("Account not found");
    expect(prismaMock.account.delete).not.toHaveBeenCalled();
  });
});
