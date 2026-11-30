import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../currencies/services/read.service.js", () => ({
  getExchangeRate: vi.fn()
}));

const { getExchangeRate } = await import("../../../currencies/services/read.service.js");
const getExchangeRateMock = vi.mocked(getExchangeRate);

const { listDebts } = await import("../read.service.js");

const owner = { id: "owner-1", name: "Owner", email: "owner@example.com" };
const participant = { id: "participant-1", name: "Friend", email: "friend@example.com" };

function debtRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "debt-1",
    userId: participant.id,
    participantName: participant.name,
    shareAmount: new Prisma.Decimal("100"),
    paidAmount: new Prisma.Decimal("0"),
    acceptance: "accepted",
    currency: "USD",
    sharedExpense: {
      ownerUserId: owner.id,
      owner,
      transaction: { type: "expense" as const }
    },
    user: participant,
    settlementRequests: [],
    ...overrides
  };
}

function setupBaseMocks() {
  prismaMock.user.findUniqueOrThrow.mockResolvedValue({
    preferredCurrency: null
  } as never);
  prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([]);
  prismaMock.settlementRequest.findMany.mockResolvedValue([]);
}

describe("listDebts", () => {
  it("returns an empty shape when the user has no debts", async () => {
    setupBaseMocks();

    const result = await listDebts("owner-1");

    expect(result).toMatchObject({ iOwe: [], owedToMe: [], settledDebts: [] });
  });

  it("classifies an expense debt as owedToMe for the owner (creditor)", async () => {
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow()
    ] as never);

    const result = await listDebts("owner-1");

    expect(result.owedToMe).toHaveLength(1);
    expect(result.iOwe).toHaveLength(0);
  });

  it("lists a proposed share as awaiting acceptance for both sides and keeps it out of the totals", async () => {
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({ acceptance: "proposed" })
    ] as never);

    for (const viewer of ["owner-1", "participant-1"]) {
      const result = await listDebts(viewer);
      expect(result.awaitingAcceptance).toHaveLength(1);
      expect(result.owedToMe).toHaveLength(0);
      expect(result.iOwe).toHaveLength(0);
      expect(result.balances).toHaveLength(0);
    }
  });

  it("shows a rejected share to the owner only and never counts it", async () => {
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({ acceptance: "rejected" })
    ] as never);

    const ownerView = await listDebts("owner-1");
    const participantView = await listDebts("participant-1");

    expect(ownerView.rejectedShares).toHaveLength(1);
    expect(ownerView.owedToMe).toHaveLength(0);
    expect(participantView.rejectedShares).toHaveLength(0);
    expect(participantView.iOwe).toHaveLength(0);
  });

  it("nulls groupId on a shared expense whose Group the participant is not in", async () => {
    setupBaseMocks();
    prismaMock.groupMember.findMany.mockResolvedValue([]);
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({
        sharedExpense: {
          ownerUserId: owner.id,
          owner,
          transaction: { type: "expense", groupId: "group-1" }
        }
      })
    ] as never);

    const result = await listDebts("participant-1");

    expect(result.iOwe[0]?.sharedExpense.transaction).toMatchObject({ groupId: null });
  });

  it("classifies the same expense debt as iOwe for the participant (debtor)", async () => {
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow()
    ] as never);

    const result = await listDebts("participant-1");

    expect(result.iOwe).toHaveLength(1);
    expect(result.owedToMe).toHaveLength(0);
  });

  it("moves a fully-paid debt into settledDebts", async () => {
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({
        shareAmount: new Prisma.Decimal("100"),
        paidAmount: new Prisma.Decimal("100")
      })
    ] as never);

    const result = await listDebts("owner-1");

    expect(result.settledDebts).toHaveLength(1);
    expect(result.owedToMe).toHaveLength(0);
  });

  it("excludes a debt unrelated to the viewer (transfer, no direction)", async () => {
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({
        sharedExpense: {
          ownerUserId: owner.id,
          owner,
          transaction: { type: "transfer" as const }
        }
      })
    ] as never);

    const result = await listDebts("owner-1");

    expect(result.iOwe).toHaveLength(0);
    expect(result.owedToMe).toHaveLength(0);
    expect(result.settledDebts).toHaveLength(0);
  });

  it("converts outstanding amounts to the user's preferred currency", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({
      preferredCurrency: "MXN"
    } as never);
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({ currency: "USD" })
    ] as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([]);
    getExchangeRateMock.mockResolvedValue(17);

    const result = await listDebts("owner-1");

    expect(getExchangeRateMock).toHaveBeenCalledWith("USD", "MXN");
    expect(result.owedToMe[0]).toMatchObject({
      outstandingAmountInPreferredCurrency: 1700
    });
  });

  it("builds per-person balances from the classified debts", async () => {
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow()
    ] as never);

    const result = await listDebts("owner-1");

    expect(result.balances).toHaveLength(1);
    expect(result.balances[0]).toMatchObject({ key: participant.id });
  });

  it("adds the deletion flags to nested, pending and approved settlement requests", async () => {
    setupBaseMocks();
    const deleted = {
      id: "sr-1",
      debtorTransactionId: null,
      creditorTransactionId: "c-1",
      linkedTransactionDeletedAt: new Date("2026-02-01")
    };
    const direct = { id: "sr-2", debtorTransactionId: null, creditorTransactionId: null, linkedTransactionDeletedAt: null };
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({ settlementRequests: [deleted, direct] })
    ] as never);
    prismaMock.settlementRequest.findMany
      .mockResolvedValueOnce([{ ...deleted, status: "pending", sharedExpenseParticipant: debtRow() }] as never)
      .mockResolvedValueOnce([{ ...direct, status: "approved", sharedExpenseParticipant: debtRow({ settlementRequests: [deleted] }) }] as never);

    const result = await listDebts("owner-1");

    type Flagged = { id: string; debtorTransactionDeleted: boolean; creditorTransactionDeleted: boolean };
    const nested = result.owedToMe[0]!.settlementRequests as unknown as Flagged[];
    expect(nested.map((r) => [r.id, r.debtorTransactionDeleted, r.creditorTransactionDeleted])).toEqual([
      ["sr-1", true, false],
      ["sr-2", false, false]
    ]);
    expect(result.pendingSettlementRequests[0]).toMatchObject({ debtorTransactionDeleted: true });
    expect(result.approvedSettlementRequests[0]).toMatchObject({ debtorTransactionDeleted: false });
    const approved = result.approvedSettlementRequests[0] as unknown as { sharedExpenseParticipant: { settlementRequests: Flagged[] } };
    const approvedNested = approved.sharedExpenseParticipant.settlementRequests;
    expect(approvedNested[0]).toMatchObject({ debtorTransactionDeleted: true });
  });
});
