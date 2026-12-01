import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

const { hideSettlement } = await import("../hide.service.js");

const participant = {
  id: "p1",
  sharedExpenseId: "se1",
  userId: "debtor",
  currency: "USD",
  shareAmount: new Prisma.Decimal("40"),
  paidAmount: new Prisma.Decimal("40"),
  status: "paid",
  sharedExpense: { id: "se1", ownerUserId: "creditor", title: "Dinner", transaction: null },
  settlementRequests: []
};
const request = (extra: Record<string, unknown> = {}) => ({
  id: "sr1",
  status: "approved",
  debtorUserId: "debtor",
  sharedExpenseParticipantId: "p1",
  hiddenByDebtorAt: null,
  hiddenByCreditorAt: null,
  ...extra
});

function arrange(row: unknown, open = 0) {
  prismaMock.settlementRequest.findFirst.mockResolvedValue(row as never);
  prismaMock.settlementReversal.count.mockResolvedValue(open);
  prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.sharedExpenseParticipant.findUniqueOrThrow.mockResolvedValue(participant as never);
}

function expectNoFinancialWrites() {
  for (const model of [prismaMock.transaction, prismaMock.transactionRelation, prismaMock.sharedExpenseParticipant, prismaMock.sharedExpense, prismaMock.notification]) {
    for (const method of ["create", "createMany", "update", "updateMany", "delete", "deleteMany"] as const) {
      expect(model[method]).not.toHaveBeenCalled();
    }
  }
}

describe("hideSettlement", () => {
  it("sets only the creditor's column for the creditor and writes nothing else", async () => {
    arrange(request());
    await hideSettlement("creditor", "sr1");
    expect(prismaMock.settlementRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "sr1", hiddenByCreditorAt: null },
      data: { hiddenByCreditorAt: expect.any(Date) }
    });
    expectNoFinancialWrites();
  });

  it("sets only the debtor's column for the debtor", async () => {
    arrange(request());
    await hideSettlement("debtor", "sr1");
    expect(prismaMock.settlementRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "sr1", hiddenByDebtorAt: null },
      data: { hiddenByDebtorAt: expect.any(Date) }
    });
  });

  it("is idempotent: an already hidden row is returned without a write", async () => {
    arrange(request({ hiddenByCreditorAt: new Date() }));
    const result = await hideSettlement("creditor", "sr1");
    expect(prismaMock.settlementRequest.updateMany).not.toHaveBeenCalled();
    expect(result.debt).toBeDefined();
  });

  it("hides a direct-settle row (both accounts null) and a legacy never-applied row alike", async () => {
    for (const extra of [{ debtorAccountId: null, creditorAccountId: null }, { debtorAccountId: "da", creditorAccountId: null }]) {
      arrange(request(extra));
      await hideSettlement("creditor", "sr1");
    }
    expect(prismaMock.settlementRequest.updateMany).toHaveBeenCalledTimes(2);
    expectNoFinancialWrites();
  });

  it("scopes the lookup to the two parties and answers 404 to anyone else", async () => {
    arrange(null);
    await expect(hideSettlement("stranger", "sr1")).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.settlementRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "sr1", OR: [{ debtorUserId: "stranger" }, { creditorUserId: "stranger" }] } })
    );
  });

  it("answers 409 for a pending request and while a reversal is open", async () => {
    arrange(request({ status: "pending" }));
    await expect(hideSettlement("creditor", "sr1")).rejects.toMatchObject({ statusCode: 409 });
    arrange(request(), 1);
    await expect(hideSettlement("creditor", "sr1")).rejects.toMatchObject({ statusCode: 409 });
    expectNoFinancialWrites();
  });
});
