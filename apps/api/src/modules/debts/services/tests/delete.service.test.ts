import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../notifications/services/create.service.js", () => ({ createNotifications: vi.fn() }));

const { createNotifications } = await import("../../../notifications/services/create.service.js");
const { deleteSettlement } = await import("../delete.service.js");
const createNotificationsMock = vi.mocked(createNotifications);

const participant = (overrides: Record<string, unknown> = {}) => ({
  id: "p1",
  sharedExpenseId: "se1",
  userId: "debtor",
  currency: "USD",
  shareAmount: new Prisma.Decimal("100"),
  paidAmount: new Prisma.Decimal("100"),
  status: "paid",
  sharedExpense: {
    id: "se1",
    ownerUserId: "creditor",
    title: "Dinner",
    transaction: { type: "expense", groupId: "g1", categoryId: null, executionCurrency: "USD" }
  },
  settlementRequests: [],
  ...overrides
});

const request = (overrides: Record<string, unknown> = {}) => ({
  id: "sr1",
  debtorUserId: "debtor",
  creditorUserId: "creditor",
  status: "approved",
  amount: new Prisma.Decimal("40"),
  debtorAccountId: "da",
  creditorAccountId: "ca",
  creditor: { id: "creditor", username: "alice" },
  sharedExpenseParticipant: participant(),
  ...overrides
});

function arrange(row: unknown, { deleted = 1, claimed = 1 } = {}) {
  prismaMock.settlementRequest.findFirst.mockResolvedValue(row as never);
  prismaMock.settlementRequest.deleteMany.mockResolvedValue({ count: deleted });
  prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: claimed });
  prismaMock.sharedExpense.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.sharedExpenseParticipant.findUniqueOrThrow.mockResolvedValue(
    participant({ paidAmount: new Prisma.Decimal("60"), status: "partial" }) as never
  );
}

function expectNoTransactionWrites() {
  for (const model of [prismaMock.transaction, prismaMock.transactionRelation]) {
    expect(model.create).not.toHaveBeenCalled();
    expect(model.createMany).not.toHaveBeenCalled();
    expect(model.update).not.toHaveBeenCalled();
    expect(model.updateMany).not.toHaveBeenCalled();
    expect(model.delete).not.toHaveBeenCalled();
    expect(model.deleteMany).not.toHaveBeenCalled();
  }
}

describe("deleteSettlement", () => {
  it("scopes the lookup by creditor and returns 404 when nothing matches (debtor, stranger, repeat)", async () => {
    arrange(null);

    await expect(deleteSettlement("debtor", "sr1")).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.settlementRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "sr1", creditorUserId: "debtor" } })
    );
    expect(prismaMock.settlementRequest.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes the row, decrements paidAmount, recomputes the status, reopens the expense and notifies the debtor", async () => {
    arrange(request());

    const result = await deleteSettlement("creditor", "sr1");

    expect(prismaMock.settlementRequest.deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: "sr1", creditorUserId: "creditor", status: "approved" })
    });
    const claim = prismaMock.sharedExpenseParticipant.updateMany.mock.calls[0]![0] as {
      where: { id: string; paidAmount: Prisma.Decimal };
      data: { paidAmount: Prisma.Decimal; status: string };
    };
    expect(claim.where.paidAmount.toFixed()).toBe("100");
    expect(claim.data.paidAmount.toFixed()).toBe("60");
    expect(claim.data.status).toBe("partial");
    expect(prismaMock.sharedExpense.updateMany).toHaveBeenCalledWith({
      where: { id: "se1", status: "settled" },
      data: { status: "open" }
    });
    expect(createNotificationsMock).toHaveBeenCalledWith(prismaMock, [
      expect.objectContaining({
        userId: "debtor",
        senderUserId: "creditor",
        type: "shared_expense_updated",
        metadata: { sharedExpenseId: "se1", participantId: "p1", groupId: "g1" }
      })
    ]);
    expect(result.debt.id).toBe("p1");
    expectNoTransactionWrites();
  });

  it("sets the status to pending when nothing remains paid", async () => {
    arrange(request({ amount: new Prisma.Decimal("100") }));

    await deleteSettlement("creditor", "sr1");

    expect((prismaMock.sharedExpenseParticipant.updateMany.mock.calls[0]![0] as { data: { status: string } }).data.status).toBe("pending");
  });

  it("deletes a direct-settle row (both accounts null)", async () => {
    arrange(request({ debtorAccountId: null, creditorAccountId: null }));

    await expect(deleteSettlement("creditor", "sr1")).resolves.toBeDefined();
  });

  it("deletes an applied row whose transactions were later deleted", async () => {
    arrange(
      request({
        debtorTransactionId: null,
        creditorTransactionId: null,
        linkedTransactionDeletedAt: new Date("2026-01-01"),
        creditorAccountId: "ca"
      })
    );

    await expect(deleteSettlement("creditor", "sr1")).resolves.toBeDefined();
    expectNoTransactionWrites();
  });

  it("refuses a legacy flip artifact with 409 and changes nothing", async () => {
    arrange(request({ creditorAccountId: null, debtorAccountId: "da" }));

    await expect(deleteSettlement("creditor", "sr1")).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("never applied")
    });
    expect(prismaMock.settlementRequest.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.sharedExpenseParticipant.updateMany).not.toHaveBeenCalled();
    expect(createNotificationsMock).not.toHaveBeenCalled();
  });

  it("refuses a pending request with 409", async () => {
    arrange(request({ status: "pending" }));

    await expect(deleteSettlement("creditor", "sr1")).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.settlementRequest.deleteMany).not.toHaveBeenCalled();
  });

  it("refuses with 409 when the amount exceeds paidAmount (floor guard)", async () => {
    arrange(request({ sharedExpenseParticipant: participant({ paidAmount: new Prisma.Decimal("30") }) }));

    await expect(deleteSettlement("creditor", "sr1")).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.settlementRequest.deleteMany).not.toHaveBeenCalled();
  });

  it("returns 409 when a concurrent delete removed the row first", async () => {
    arrange(request(), { deleted: 0 });

    await expect(deleteSettlement("creditor", "sr1")).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.sharedExpenseParticipant.updateMany).not.toHaveBeenCalled();
  });

  it("returns 409 when paidAmount changed under the compare-and-set", async () => {
    arrange(request(), { claimed: 0 });

    await expect(deleteSettlement("creditor", "sr1")).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.sharedExpense.updateMany).not.toHaveBeenCalled();
    expect(createNotificationsMock).not.toHaveBeenCalled();
  });
});
