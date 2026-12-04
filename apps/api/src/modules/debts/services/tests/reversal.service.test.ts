import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../notifications/services/create.service.js", () => ({ createNotifications: vi.fn() }));
vi.mock("../../../transactions/services/delete.service.js", () => ({ deleteTransactionInTx: vi.fn() }));
vi.mock("../reversalVerification.service.js", () => ({ verifyReversalTransaction: vi.fn() }));

const { createNotifications } = await import("../../../notifications/services/create.service.js");
const { deleteTransactionInTx } = await import("../../../transactions/services/delete.service.js");
const { verifyReversalTransaction } = await import("../reversalVerification.service.js");
const {
  approveSettlementReversal,
  cancelSettlementReversal,
  listSettlementReversals,
  rejectSettlementReversal,
  requestSettlementReversal,
  voidOpenReversals
} = await import("../reversal.service.js");

const user = (id: string) => ({ id, name: id, nickname: null, username: id, identityVisibility: "username_only" });
const participant = (extra: Record<string, unknown> = {}) => ({
  id: "p1",
  sharedExpenseId: "se1",
  currency: "USD",
  shareAmount: new Prisma.Decimal("40"),
  paidAmount: new Prisma.Decimal("40"),
  sharedExpense: { id: "se1", title: "Dinner", ownerUserId: "creditor", transaction: null },
  ...extra
});
const settlement = (extra: Record<string, unknown> = {}) => ({
  id: "sr1",
  status: "approved",
  amount: new Prisma.Decimal("40"),
  debtorUserId: "debtor",
  creditorUserId: "creditor",
  debtorAccountId: "da",
  creditorAccountId: "ca",
  debtorTransactionId: "dt",
  creditorTransactionId: "ct",
  debtor: user("debtor"),
  creditor: user("creditor"),
  sharedExpenseParticipant: participant(),
  ...extra
});
const attempt = (extra: Record<string, unknown> = {}) => ({
  id: "r1",
  settlementRequestId: "sr1",
  openSlot: "sr1",
  status: "requested",
  requestedByUserId: "debtor",
  counterpartyUserId: "creditor",
  requesterIsDebtor: true,
  debtorRemovesTransaction: false,
  creditorRemovesTransaction: false,
  debtorConsentTxUpdatedAt: null,
  creditorConsentTxUpdatedAt: null,
  debtorOutcome: null,
  creditorOutcome: null,
  debtorKeepReason: null,
  creditorKeepReason: null,
  removedDebtorTransactionId: null,
  removedCreditorTransactionId: null,
  amount: new Prisma.Decimal("40"),
  currency: "USD",
  sharedExpenseId: "se1",
  sharedExpenseTitle: "Dinner",
  createdAt: new Date(),
  resolvedAt: null,
  resolvedByUserId: null,
  requestedBy: user("debtor"),
  counterparty: user("creditor"),
  ...extra
});

beforeEach(() => {
  vi.mocked(createNotifications).mockReset();
  vi.mocked(deleteTransactionInTx).mockReset();
  vi.mocked(verifyReversalTransaction).mockReset();
});

describe("requestSettlementReversal", () => {
  it("creates the attempt with the requester's consent snapshot, clears both hide flags and notifies the counterparty", async () => {
    const updatedAt = new Date("2024-01-01T00:00:00Z");
    prismaMock.settlementRequest.findFirst.mockResolvedValue(settlement() as never);
    prismaMock.transaction.findFirst.mockResolvedValue({ updatedAt } as never);
    prismaMock.settlementReversal.create.mockResolvedValue(attempt({ debtorRemovesTransaction: true, debtorConsentTxUpdatedAt: updatedAt }) as never);

    const result = await requestSettlementReversal("debtor", "sr1", { removeMyTransaction: true });

    expect(prismaMock.settlementReversal.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ openSlot: "sr1", requesterIsDebtor: true, debtorRemovesTransaction: true, debtorConsentTxUpdatedAt: updatedAt, counterpartyUserId: "creditor" }) })
    );
    expect(prismaMock.settlementRequest.updateMany).toHaveBeenCalledWith({ where: { id: "sr1" }, data: { hiddenByDebtorAt: null, hiddenByCreditorAt: null } });
    expect(vi.mocked(createNotifications).mock.calls[0]![1]).toEqual([
      expect.objectContaining({ userId: "creditor", type: "settlement_reversal_requested", message: expect.stringContaining("Nothing changes until you approve") })
    ]);
    expect(result.reversal).toMatchObject({ iRequested: true, ownRemovesTransaction: true });
    for (const model of [prismaMock.transaction, prismaMock.sharedExpenseParticipant, prismaMock.sharedExpense]) {
      expect(model.update).not.toHaveBeenCalled();
      expect(model.updateMany).not.toHaveBeenCalled();
      expect(model.delete).not.toHaveBeenCalled();
    }
  });

  it("stores no consent when the requester says no or has no live transaction", async () => {
    prismaMock.settlementRequest.findFirst.mockResolvedValue(settlement() as never);
    prismaMock.transaction.findFirst.mockResolvedValue(null);
    prismaMock.settlementReversal.create.mockResolvedValue(attempt() as never);
    await requestSettlementReversal("debtor", "sr1", { removeMyTransaction: true });
    expect(prismaMock.settlementReversal.create.mock.calls[0]![0].data).toMatchObject({ debtorRemovesTransaction: false, debtorConsentTxUpdatedAt: null });
  });

  it("answers 404 for a non-party and 409 for a non-applied settlement or an excessive amount", async () => {
    prismaMock.settlementRequest.findFirst.mockResolvedValue(null);
    await expect(requestSettlementReversal("stranger", "sr1", { removeMyTransaction: false })).rejects.toMatchObject({ statusCode: 404 });
    prismaMock.settlementRequest.findFirst.mockResolvedValue(settlement({ status: "pending" }) as never);
    await expect(requestSettlementReversal("debtor", "sr1", { removeMyTransaction: false })).rejects.toMatchObject({ statusCode: 409 });
    prismaMock.settlementRequest.findFirst.mockResolvedValue(settlement({ creditorAccountId: null }) as never);
    await expect(requestSettlementReversal("debtor", "sr1", { removeMyTransaction: false })).rejects.toMatchObject({ statusCode: 409 });
    prismaMock.settlementRequest.findFirst.mockResolvedValue(settlement({ sharedExpenseParticipant: participant({ paidAmount: new Prisma.Decimal("10") }) }) as never);
    await expect(requestSettlementReversal("debtor", "sr1", { removeMyTransaction: false })).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.settlementReversal.create).not.toHaveBeenCalled();
  });

  it("maps the unique openSlot violation to 409", async () => {
    prismaMock.settlementRequest.findFirst.mockResolvedValue(settlement() as never);
    prismaMock.settlementReversal.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }));
    await expect(requestSettlementReversal("debtor", "sr1", { removeMyTransaction: false })).rejects.toMatchObject({ statusCode: 409, message: "A reversal is already pending" });
  });
});

describe("reject and cancel", () => {
  it.each([
    ["rejected", "counterpartyUserId", "creditor", rejectSettlementReversal, "settlement_reversal_rejected", "debtor"],
    ["cancelled", "requestedByUserId", "debtor", cancelSettlementReversal, "settlement_reversal_cancelled", "creditor"]
  ] as const)("%s: claims only an open attempt of the right role and notifies the other party", async (status, roleKey, actor, fn, type, other) => {
    prismaMock.settlementReversal.findFirst.mockResolvedValue(attempt({ settlementRequest: null }) as never);
    prismaMock.settlementReversal.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.settlementReversal.findUniqueOrThrow.mockResolvedValue(attempt({ status }) as never);

    const result = await fn(actor, "r1");

    expect(prismaMock.settlementReversal.updateMany).toHaveBeenCalledWith({
      where: { id: "r1", status: "requested", [roleKey]: actor },
      data: { status, resolvedAt: expect.any(Date), resolvedByUserId: actor, openSlot: null }
    });
    expect(vi.mocked(createNotifications).mock.calls[0]![1]).toEqual([expect.objectContaining({ userId: other, type, message: expect.stringContaining("Nothing changed") })]);
    expect(result.reversal.status).toBe(status);
  });

  it("answers 404 to the wrong role and 409 when already resolved", async () => {
    prismaMock.settlementReversal.findFirst.mockResolvedValue(null);
    await expect(rejectSettlementReversal("debtor", "r1")).rejects.toMatchObject({ statusCode: 404 });
    await expect(cancelSettlementReversal("creditor", "r1")).rejects.toMatchObject({ statusCode: 404 });
    prismaMock.settlementReversal.findFirst.mockResolvedValue(attempt({ status: "approved", settlementRequest: null }) as never);
    prismaMock.settlementReversal.updateMany.mockResolvedValue({ count: 0 });
    await expect(rejectSettlementReversal("creditor", "r1")).rejects.toMatchObject({ statusCode: 409 });
    expect(createNotifications).not.toHaveBeenCalled();
  });
});

describe("approveSettlementReversal", () => {
  function arrangeApproval(extra: { claim?: number; settlementClaim?: number; paidClaim?: number; paid?: string } = {}) {
    prismaMock.settlementReversal.findFirst.mockResolvedValue(attempt({ debtorRemovesTransaction: true, debtorConsentTxUpdatedAt: new Date() }) as never);
    prismaMock.settlementReversal.updateMany.mockResolvedValue({ count: extra.claim ?? 1 });
    prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: extra.settlementClaim ?? 1 });
    prismaMock.settlementRequest.findUniqueOrThrow.mockResolvedValue(settlement({ sharedExpenseParticipant: participant({ paidAmount: new Prisma.Decimal(extra.paid ?? "40") }) }) as never);
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: extra.paidClaim ?? 1 });
    prismaMock.sharedExpense.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.settlementReversal.findUniqueOrThrow.mockResolvedValue(attempt({ debtorRemovesTransaction: true, creditorRemovesTransaction: true }) as never);
    prismaMock.settlementReversal.update.mockResolvedValue(attempt({ status: "approved", debtorOutcome: "removed", creditorOutcome: "kept", creditorKeepReason: "corrected" }) as never);
    prismaMock.sharedExpenseParticipant.findUniqueOrThrow.mockResolvedValue({ ...participant({ paidAmount: new Prisma.Decimal(0), status: "pending" }), settlementRequests: [] } as never);
    prismaMock.groupMember.findMany.mockResolvedValue([]);
    vi.mocked(verifyReversalTransaction)
      .mockResolvedValueOnce({ outcome: "removed", keepReason: null, transactionId: "dt" })
      .mockResolvedValueOnce({ outcome: "kept", keepReason: "corrected", transactionId: "ct" });
  }

  it("restores the debt, deletes only the verified side and records both outcomes", async () => {
    arrangeApproval();

    const result = await approveSettlementReversal("creditor", "r1", { removeMyTransaction: true, ownTransactionUpdatedAt: "2024-01-01T00:00:00.000Z" });

    expect(prismaMock.settlementRequest.updateMany).toHaveBeenCalledWith({ where: expect.objectContaining({ id: "sr1", status: "approved" }), data: { status: "reversed" } });
    expect(prismaMock.sharedExpenseParticipant.updateMany).toHaveBeenCalledWith({ where: { id: "p1", paidAmount: new Prisma.Decimal("40") }, data: { paidAmount: new Prisma.Decimal("0"), status: "pending" } });
    expect(prismaMock.sharedExpense.updateMany).toHaveBeenCalledWith({ where: { id: "se1", status: "settled" }, data: { status: "open" } });
    expect(deleteTransactionInTx).toHaveBeenCalledTimes(1);
    expect(deleteTransactionInTx).toHaveBeenCalledWith(expect.anything(), "debtor", "dt");
    expect(prismaMock.settlementReversal.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ debtorOutcome: "removed", creditorOutcome: "kept", creditorKeepReason: "corrected", removedDebtorTransactionId: "dt", removedCreditorTransactionId: null }) })
    );
    expect(vi.mocked(createNotifications).mock.calls[0]![1]).toEqual([
      expect.objectContaining({ userId: "debtor", type: "settlement_reversal_approved", message: expect.stringContaining("Your transaction for this settlement was removed.") })
    ]);
    expect(result.reversal).toMatchObject({ ownOutcome: "kept", ownKeepReason: "corrected" });
    expect(result.message).toContain("Delete or adjust it yourself");
  });

  it("verifies both sides before deleting either", async () => {
    arrangeApproval();
    vi.mocked(deleteTransactionInTx).mockImplementation(async () => {
      expect(verifyReversalTransaction).toHaveBeenCalledTimes(2);
    });
    await approveSettlementReversal("creditor", "r1", { removeMyTransaction: false });
    expect(deleteTransactionInTx).toHaveBeenCalled();
  });

  it("answers 404 to the requester, 409 when not open, and rolls back on any failed claim", async () => {
    prismaMock.settlementReversal.findFirst.mockResolvedValue(null);
    await expect(approveSettlementReversal("debtor", "r1", { removeMyTransaction: false })).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.settlementReversal.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "r1", counterpartyUserId: "debtor" } }));

    prismaMock.settlementReversal.findFirst.mockResolvedValue(attempt({ status: "cancelled" }) as never);
    await expect(approveSettlementReversal("creditor", "r1", { removeMyTransaction: false })).rejects.toMatchObject({ statusCode: 409 });

    for (const extra of [{ claim: 0 }, { settlementClaim: 0 }, { paidClaim: 0 }, { paid: "10" }]) {
      arrangeApproval(extra);
      await expect(approveSettlementReversal("creditor", "r1", { removeMyTransaction: false })).rejects.toMatchObject({ statusCode: 409 });
    }
    expect(deleteTransactionInTx).not.toHaveBeenCalled();
    expect(createNotifications).not.toHaveBeenCalled();
  });
});

describe("listSettlementReversals and voidOpenReversals", () => {
  it("lists only attempts where the caller is a party, 50 per page", async () => {
    prismaMock.settlementReversal.findMany.mockResolvedValue([attempt()] as never);
    prismaMock.settlementReversal.count.mockResolvedValue(1);

    const result = await listSettlementReversals("debtor", { status: "requested", page: 2 });

    expect(prismaMock.settlementReversal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: [{ requestedByUserId: "debtor" }, { counterpartyUserId: "debtor" }], status: "requested" }, skip: 50, take: 50 })
    );
    expect(result).toMatchObject({ total: 1, page: 2, pageSize: 50 });
    expect(result.reversals[0]).not.toHaveProperty("creditorOutcome");
  });

  it("voids open attempts of an expense's settlements and clears their slot", async () => {
    await voidOpenReversals(prismaMock, "se1");
    expect(prismaMock.settlementReversal.updateMany).toHaveBeenCalledWith({
      where: { status: "requested", settlementRequest: { sharedExpenseParticipant: { sharedExpenseId: "se1" } } },
      data: { status: "voided", resolvedAt: expect.any(Date), openSlot: null }
    });
  });
});
