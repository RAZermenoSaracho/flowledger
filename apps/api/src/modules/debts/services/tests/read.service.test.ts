import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../currencies/services/read.service.js", async () =>
  (await import("../../../../tests/helpers/rateServiceMock.js")).rateServiceMock()
);

const { getExchangeRate } = await import("../../../currencies/services/read.service.js");
const getExchangeRateMock = vi.mocked(getExchangeRate);

vi.mock("../settlementValidation.service.js", () => ({
  assertSettlementAccount: vi.fn(),
  assertSettlementCategory: vi.fn(),
  resolveSettlementExpenseOffsetCategoryId: vi.fn()
}));
const { assertSettlementAccount, assertSettlementCategory, resolveSettlementExpenseOffsetCategoryId } = await import(
  "../settlementValidation.service.js"
);

const { getSettlementApprovalPreview, listDebts } = await import("../read.service.js");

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
  prismaMock.settlementReversal.findMany.mockResolvedValue([]);}

describe("listDebts", () => {
  it("queries the approved list with the viewer's visibility filter and includes reversed rows", async () => {
    setupBaseMocks();
    await listDebts("user-1");
    const approvedQuery = prismaMock.settlementRequest.findMany.mock.calls.map(([args]) => args).find((args) => JSON.stringify(args?.where).includes("reversed"));
    expect(approvedQuery?.where).toMatchObject({ status: { in: ["approved", "reversed"] }, debtorUserId: "user-1", NOT: expect.anything() });
  });

  it("returns reversalRequests for the viewer's open attempts", async () => {
    setupBaseMocks();
    await listDebts("user-1");
    expect(prismaMock.settlementReversal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: "requested", OR: [{ requestedByUserId: "user-1" }, { counterpartyUserId: "user-1" }] } })
    );
  });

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
    prismaMock.settlementReversal.findMany.mockResolvedValue([]);    getExchangeRateMock.mockResolvedValue(17);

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

describe("listDebts settlement privacy", () => {
  it("hides the debtor's ledger references from the creditor and the creditor's from the debtor", async () => {
    const request = {
      id: "sr-1",
      status: "pending",
      sharedExpenseParticipantId: "debt-1",
      debtorUserId: participant.id,
      creditorUserId: owner.id,
      amount: new Prisma.Decimal("10"),
      debtorAccountId: "da",
      debtorAccountAmount: new Prisma.Decimal("200"),
      debtorCategoryId: "dc",
      debtorTransactionId: "dt",
      creditorAccountId: "ca",
      creditorCategoryId: "cc",
      creditorTransactionId: "ct",
      linkedTransactionDeletedAt: null,
      debtor: participant,
      creditor: owner,
      sharedExpenseParticipant: debtRow()
    };
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([debtRow({ settlementRequests: [request] })] as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([request] as never);

    const asCreditor = await listDebts(owner.id);
    const asDebtor = await listDebts(participant.id);

    for (const field of ["debtorAccountId", "debtorAccountAmount", "debtorCategoryId", "debtorTransactionId"]) {
      expect(asCreditor.pendingSettlementRequests[0]).not.toHaveProperty(field);
      expect(asCreditor.owedToMe[0]!.settlementRequests[0]).not.toHaveProperty(field);
      expect(asDebtor.pendingSettlementRequests[0]).toHaveProperty(field);
    }
    for (const field of ["creditorAccountId", "creditorCategoryId", "creditorTransactionId"]) {
      expect(asDebtor.pendingSettlementRequests[0]).not.toHaveProperty(field);
      expect(asCreditor.pendingSettlementRequests[0]).toHaveProperty(field);
    }
  });

  it("lists outstanding debts with a reversed settlement for both the debtor and the creditor", async () => {
    setupBaseMocks();
    const reversed = {
      id: "sr-r",
      status: "reversed",
      debtorUserId: participant.id,
      creditorUserId: owner.id,
      sharedExpenseParticipantId: "debt-1"
    };
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({ settlementRequests: [reversed] }),
      debtRow({ id: "debt-2", settlementRequests: [{ ...reversed, id: "sr-a", status: "approved" }] })
    ] as never);

    const asCreditor = await listDebts(owner.id);
    const asDebtor = await listDebts(participant.id);

    expect(asCreditor.reversedSettlementDebts.map((debt) => debt.id)).toEqual(["debt-1"]);
    expect(asDebtor.reversedSettlementDebts.map((debt) => debt.id)).toEqual(["debt-1"]);
    expect(asCreditor.settledDebts).toHaveLength(0);
  });

  it.each([
    ["debtor", "participant-1", "hiddenByDebtorAt"],
    ["creditor", "owner-1", "hiddenByCreditorAt"]
  ])("omits a debt whose only reversed settlement the %s viewer hid", async (_role, viewerId, hiddenField) => {
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({
        settlementRequests: [
          {
            id: "sr-r",
            status: "reversed",
            debtorUserId: "participant-1",
            creditorUserId: "owner-1",
            sharedExpenseParticipantId: "debt-1",
            [hiddenField]: new Date("2026-02-01")
          }
        ]
      })
    ] as never);

    const result = await listDebts(viewerId);

    expect(result.reversedSettlementDebts).toHaveLength(0);
  });

  it("omits a reversed settlement's debt once it is fully settled again", async () => {
    setupBaseMocks();
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue([
      debtRow({
        paidAmount: new Prisma.Decimal("100"),
        settlementRequests: [
          { id: "sr-r", status: "reversed", debtorUserId: participant.id, creditorUserId: owner.id, sharedExpenseParticipantId: "debt-1" }
        ]
      })
    ] as never);

    const result = await listDebts(owner.id);

    expect(result.reversedSettlementDebts).toHaveLength(0);
    expect(result.settledDebts).toHaveLength(1);
  });
});

describe("getSettlementApprovalPreview", () => {
  const debtor = { id: "user-1", username: "debtor", nickname: null, name: "Debtor", identityVisibility: "username_only" };
  function pending(overrides: Record<string, unknown> = {}) {
    return {
      id: "sr-1",
      debtorUserId: "user-1",
      creditorUserId: "owner-1",
      amount: new Prisma.Decimal("50"),
      debtorAccountId: "debtor-acc",
      debtorAccountAmount: new Prisma.Decimal("850"),
      debtorCategoryId: "debtor-cat",
      note: null,
      paymentInfo: null,
      debtor,
      creditor: { ...debtor, id: "owner-1", username: "owner" },
      sharedExpenseParticipant: {
        ...debtRow({ userId: "user-1", sharedExpense: { ownerUserId: "owner-1", owner, title: "Dinner", transaction: { type: "expense", groupId: null, categoryId: "cat-orig" } } })
      },
      ...overrides
    };
  }
  function arrange() {
    prismaMock.settlementRequest.findFirst.mockResolvedValue(pending() as never);
    vi.mocked(assertSettlementAccount)
      .mockResolvedValueOnce({ id: "debtor-acc", name: "SECRET DEBTOR ACCOUNT", currency: "MXN" } as never)
      .mockResolvedValueOnce({ id: "c-acc", name: "Checking", currency: "USD" } as never);
    vi.mocked(assertSettlementCategory).mockResolvedValue(undefined as never);
    vi.mocked(resolveSettlementExpenseOffsetCategoryId).mockResolvedValue("cat-orig");
    prismaMock.category.findMany.mockResolvedValue([
      { id: "c-cat", name: "Income" },
      { id: "cat-orig", name: "Food" }
    ] as never);
  }

  it("returns the creditor's income transaction in full and the debtor's expense as amount and currency only", async () => {
    arrange();

    const preview = await getSettlementApprovalPreview("owner-1", "sr-1", { accountId: "c-acc", categoryId: "c-cat" });

    expect(preview.blockers).toEqual([]);
    expect(preview.own).toMatchObject({
      type: "income",
      account: { name: "Checking", currency: "USD" },
      category: { name: "Income" },
      expenseOffsetCategory: { name: "Food" },
      dateRule: "at_approval"
    });
    expect(preview.counterparty).toMatchObject({ role: "debtor", type: "expense", currency: "USD" });
    expect(preview.debt.outstandingAfter.toFixed()).toBe("50");
    const serialized = JSON.stringify(preview);
    for (const secret of ["SECRET DEBTOR ACCOUNT", "debtor-acc", "debtor-cat", "850", "MXN"]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it("writes nothing", async () => {
    arrange();
    await getSettlementApprovalPreview("owner-1", "sr-1", { accountId: "c-acc", categoryId: "c-cat" });
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
    expect(prismaMock.settlementRequest.update).not.toHaveBeenCalled();
    expect(prismaMock.settlementRequest.updateMany).not.toHaveBeenCalled();
  });

  it("lists a missing choice as a blocker on the creditor's side and returns no own transaction", async () => {
    prismaMock.settlementRequest.findFirst.mockResolvedValue(pending() as never);

    const preview = await getSettlementApprovalPreview("owner-1", "sr-1", {});

    expect(preview.own).toBeNull();
    expect(preview.blockers).toEqual([{ side: "you", message: expect.stringContaining("account") }]);
    expect(preview.counterparty.amount.toFixed()).toBe("50");
  });

  it("attributes a debtor-side failure to the requester without leaking ids", async () => {
    prismaMock.settlementRequest.findFirst.mockResolvedValue(pending() as never);
    vi.mocked(assertSettlementAccount).mockRejectedValueOnce(Object.assign(new Error("x"), { statusCode: 400 }));
    const { HttpError } = await import("../../../../utils/httpError.js");
    vi.mocked(assertSettlementAccount).mockReset();
    vi.mocked(assertSettlementAccount).mockRejectedValueOnce(new HttpError(400, "Account does not exist or is archived"));

    const preview = await getSettlementApprovalPreview("owner-1", "sr-1", { accountId: "c-acc", categoryId: "c-cat" });

    expect(preview.blockers[0]).toMatchObject({ side: "requester" });
    expect(JSON.stringify(preview)).not.toContain("debtor-acc");
  });

  it("answers 404 for anyone who is not the creditor of a pending request", async () => {
    prismaMock.settlementRequest.findFirst.mockResolvedValue(null);
    await expect(getSettlementApprovalPreview("user-1", "sr-1", {})).rejects.toMatchObject({ statusCode: 404 });
  });

  it("answers 409 for an already approved request", async () => {
    prismaMock.settlementRequest.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "sr-1" } as never);
    await expect(getSettlementApprovalPreview("owner-1", "sr-1", {})).rejects.toMatchObject({ statusCode: 409 });
  });
});
