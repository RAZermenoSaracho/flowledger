import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "../../../../utils/httpError.js";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../../notifications/services/create.service.js", () => ({
  createNotifications: vi.fn()
}));

vi.mock("../../../transactions/utils/transactionCurrency.js", () => ({
  resolveTransactionCurrencyFields: vi.fn()
}));

vi.mock("../settlementValidation.service.js", () => ({
  assertSettlementAccount: vi.fn(),
  assertSettlementCategory: vi.fn(),
  resolveSettlementExpenseOffsetCategoryId: vi.fn()
}));

const { createNotifications } = await import(
  "../../../notifications/services/create.service.js"
);
const { resolveTransactionCurrencyFields } = await import(
  "../../../transactions/utils/transactionCurrency.js"
);
const {
  assertSettlementAccount,
  assertSettlementCategory,
  resolveSettlementExpenseOffsetCategoryId
} = await import("../settlementValidation.service.js");

const createNotificationsMock = vi.mocked(createNotifications);
const resolveTransactionCurrencyFieldsMock = vi.mocked(resolveTransactionCurrencyFields);
const assertSettlementAccountMock = vi.mocked(assertSettlementAccount);
const assertSettlementCategoryMock = vi.mocked(assertSettlementCategory);
const resolveSettlementExpenseOffsetCategoryIdMock = vi.mocked(
  resolveSettlementExpenseOffsetCategoryId
);

const {
  approveBatchSettlements,
  approveSettlement,
  rejectSettlement,
  withdrawSettlement,
  settleDebtDirectly,
  settleSharedExpenseIfComplete
} = await import("../update.service.js");

function debtRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "debt-1",
    sharedExpenseId: "se-1",
    userId: "user-1",
    currency: "USD",
    shareAmount: new Prisma.Decimal("100"),
    paidAmount: new Prisma.Decimal("0"),
    acceptance: "accepted",
    sharedExpense: {
      ownerUserId: "owner-1",
      title: "Dinner",
      transaction: { type: "expense" as const, groupId: null, categoryId: "cat-orig" }
    },
    settlementRequests: [],
    ...overrides
  };
}

describe("settleSharedExpenseIfComplete", () => {
  it("marks the shared expense settled when no participants remain unpaid", async () => {
    prismaMock.sharedExpenseParticipant.count.mockResolvedValue(0);
    prismaMock.sharedExpense.update.mockResolvedValue({} as never);

    await settleSharedExpenseIfComplete("se-1");

    expect(prismaMock.sharedExpense.update).toHaveBeenCalledWith({
      where: { id: "se-1" },
      data: { status: "settled" }
    });
  });

  it("does nothing when participants are still unpaid", async () => {
    prismaMock.sharedExpenseParticipant.count.mockResolvedValue(1);

    await settleSharedExpenseIfComplete("se-1");

    expect(prismaMock.sharedExpense.update).not.toHaveBeenCalled();
  });
});

describe("settleDebtDirectly", () => {
  it("throws a 404 when the debt doesn't exist", async () => {
    prismaMock.sharedExpenseParticipant.findFirst.mockResolvedValue(null);

    await expect(settleDebtDirectly("owner-1", "debt-1")).rejects.toThrow(
      "Debt not found"
    );
  });

  it("loads the debt for the owner or participant, then 404s unless the caller is the creditor", async () => {
    prismaMock.sharedExpenseParticipant.findFirst.mockResolvedValue(debtRow() as never);

    await expect(settleDebtDirectly("user-1", "debt-1")).rejects.toThrow("Debt not found");
    expect(prismaMock.sharedExpenseParticipant.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "debt-1", OR: [{ sharedExpense: { ownerUserId: "user-1" } }, { userId: "user-1" }] }
      })
    );
  });

  it("derives the creditor from the origin snapshot once the original transaction was deleted", async () => {
    const detached = debtRow({
      sharedExpense: { ownerUserId: "owner-1", title: "Dinner", transaction: null, originType: "expense", originGroupId: null }
    });
    prismaMock.sharedExpenseParticipant.findFirst.mockResolvedValue(detached as never);
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.sharedExpenseParticipant.findUniqueOrThrow.mockResolvedValue({ ...detached, paidAmount: detached.shareAmount } as never);
    prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.sharedExpenseParticipant.count.mockResolvedValue(1);

    await expect(settleDebtDirectly("owner-1", "debt-1")).resolves.toBeDefined();
    await expect(settleDebtDirectly("user-1", "debt-1")).rejects.toThrow("Debt not found");
  });

  it("throws a 400 when the share has not been accepted", async () => {
    prismaMock.sharedExpenseParticipant.findFirst.mockResolvedValue(
      debtRow({ acceptance: "proposed" }) as never
    );

    await expect(settleDebtDirectly("owner-1", "debt-1")).rejects.toThrow(
      "This share has not been accepted"
    );
  });

  it("throws a 400 when the debt is already settled", async () => {
    prismaMock.sharedExpenseParticipant.findFirst.mockResolvedValue(
      debtRow({
        shareAmount: new Prisma.Decimal("100"),
        paidAmount: new Prisma.Decimal("100")
      }) as never
    );

    await expect(settleDebtDirectly("owner-1", "debt-1")).rejects.toThrow(
      "Debt is already settled"
    );
  });

  it("marks the debt paid, records an approved settlement row, leaves pending requests alone and notifies the debtor", async () => {
    prismaMock.sharedExpenseParticipant.findFirst.mockResolvedValue(
      debtRow({ paidAmount: new Prisma.Decimal("30") }) as never
    );
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 1 } as never);
    prismaMock.sharedExpenseParticipant.findUniqueOrThrow.mockResolvedValue(
      debtRow({ paidAmount: new Prisma.Decimal("100"), status: "paid" }) as never
    );
    prismaMock.sharedExpenseParticipant.count.mockResolvedValue(0);
    prismaMock.sharedExpense.update.mockResolvedValue({} as never);

    const result = await settleDebtDirectly("owner-1", "debt-1");

    expect(prismaMock.settlementRequest.create).toHaveBeenCalledTimes(1);
    const { data } = prismaMock.settlementRequest.create.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(data).toMatchObject({
      sharedExpenseParticipantId: "debt-1",
      debtorUserId: "user-1",
      creditorUserId: "owner-1",
      status: "approved"
    });
    expect((data.amount as Prisma.Decimal).toFixed()).toBe("70");
    expect(data.approvedAt).toBeInstanceOf(Date);
    expect(data).not.toHaveProperty("debtorAccountId");
    expect(data).not.toHaveProperty("creditorAccountId");
    expect(data).not.toHaveProperty("debtorTransactionId");
    expect(data).not.toHaveProperty("creditorTransactionId");
    expect(prismaMock.settlementRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.settlementRequest.update).not.toHaveBeenCalled();
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
    expect(prismaMock.transactionRelation.createMany).not.toHaveBeenCalled();
    expect(createNotificationsMock).toHaveBeenCalledWith(
      prismaMock,
      expect.arrayContaining([
        expect.objectContaining({ userId: "user-1", type: "settlement_approved" }),
        expect.objectContaining({
          userId: "user-1",
          type: "settlement_payment_registration_needed",
          message: expect.stringContaining("No transaction was created automatically and your account balances did not change")
        })
      ])
    );
    expect(result.debt).toBeDefined();
  });

  it("runs in one Serializable transaction, marks the expense settled inside it, and maps P2034 to 409", async () => {
    prismaMock.sharedExpenseParticipant.findFirst.mockResolvedValue(debtRow() as never);
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 1 } as never);
    prismaMock.sharedExpenseParticipant.findUniqueOrThrow.mockResolvedValue(debtRow({ paidAmount: new Prisma.Decimal("100") }) as never);
    prismaMock.sharedExpenseParticipant.count.mockResolvedValue(0);
    prismaMock.sharedExpense.update.mockResolvedValue({} as never);

    await settleDebtDirectly("owner-1", "debt-1");

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });
    expect(prismaMock.sharedExpense.update).toHaveBeenCalledWith({ where: { id: "se-1" }, data: { status: "settled" } });

    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })
    );
    await expect(settleDebtDirectly("owner-1", "debt-1")).rejects.toMatchObject({
      statusCode: 409,
      message: "The debt changed while settling; please retry"
    });
  });

  it("records no row for a manual debtor, who has no user to own a settlement request", async () => {
    prismaMock.sharedExpenseParticipant.findFirst.mockResolvedValue(debtRow({ userId: null }) as never);
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 1 } as never);
    prismaMock.sharedExpenseParticipant.findUniqueOrThrow.mockResolvedValue(debtRow({ userId: null }) as never);
    prismaMock.sharedExpenseParticipant.count.mockResolvedValue(1);

    await settleDebtDirectly("owner-1", "debt-1");

    expect(prismaMock.settlementRequest.create).not.toHaveBeenCalled();
    expect(createNotificationsMock).not.toHaveBeenCalled();
  });
});

describe("rejectSettlement", () => {
  it("throws a 404 when there's no matching request at all", async () => {
    prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: 0 } as never);
    prismaMock.settlementRequest.findFirst.mockResolvedValue(null);

    await expect(rejectSettlement("owner-1", "sr-1")).rejects.toThrow("Settlement request not found");
  });

  it("throws a 409 when the request was already resolved (for example approved concurrently)", async () => {
    prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: 0 } as never);
    prismaMock.settlementRequest.findFirst.mockResolvedValue({ id: "sr-1" } as never);

    await expect(rejectSettlement("owner-1", "sr-1")).rejects.toMatchObject({ statusCode: 409 });
    expect(createNotificationsMock).not.toHaveBeenCalled();
  });

  it("claims only a pending request owned by the creditor, then notifies the debtor without ledger ids", async () => {
    prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: 1 } as never);
    prismaMock.settlementRequest.findUniqueOrThrow.mockResolvedValue({
      id: "sr-1",
      debtorUserId: "user-1",
      creditor: { id: "owner-1", name: "Owner" },
      amount: new Prisma.Decimal("50"),
      sharedExpenseParticipantId: "debt-1",
      sharedExpenseParticipant: {
        currency: "USD",
        sharedExpenseId: "se-1",
        sharedExpense: { title: "Dinner", transaction: { groupId: null } }
      }
    } as never);

    await rejectSettlement("owner-1", "sr-1");

    expect(prismaMock.settlementRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "sr-1", creditorUserId: "owner-1", status: "pending" },
      data: { status: "rejected" }
    });
    const [, notifications] = createNotificationsMock.mock.calls[0]!;
    expect(notifications).toEqual([expect.objectContaining({ userId: "user-1", type: "settlement_rejected" })]);
    expect(JSON.stringify(notifications)).not.toMatch(/TransactionId|AccountId|CategoryId/);
  });
});

describe("withdrawSettlement", () => {
  beforeEach(() => {
    prismaMock.$transaction.mockImplementation(((run: (tx: typeof prismaMock) => unknown) => run(prismaMock)) as never);
  });

  it("claims only the sender's own pending request and notifies the creditor", async () => {
    prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: 1 } as never);
    prismaMock.settlementRequest.findUniqueOrThrow.mockResolvedValue(
      pendingSettlementRequest({ status: "withdrawn", sharedExpenseParticipant: debtRow() }) as never
    );

    await withdrawSettlement("user-1", "sr-1");

    expect(prismaMock.settlementRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "sr-1", debtorUserId: "user-1", status: "pending" },
      data: { status: "withdrawn" }
    });
    const [, notifications] = createNotificationsMock.mock.calls[0]!;
    expect(notifications).toEqual([expect.objectContaining({ userId: "owner-1", type: "settlement_withdrawn" })]);
    expect(JSON.stringify(notifications)).not.toMatch(/TransactionId|AccountId|CategoryId/);
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
    expect(prismaMock.sharedExpenseParticipant.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["a resolved request", { id: "sr-1" }, 409],
    ["a missing or foreign request", null, 404]
  ])("refuses %s without notifying", async (_label, found, statusCode) => {
    prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: 0 } as never);
    prismaMock.settlementRequest.findFirst.mockResolvedValue(found as never);

    await expect(withdrawSettlement("user-1", "sr-1")).rejects.toMatchObject({ statusCode });
    expect(createNotificationsMock).not.toHaveBeenCalled();
  });
});

function pendingSettlementRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: "sr-1",
    debtorUserId: "user-1",
    creditorUserId: "owner-1",
    debtor: { id: "user-1", name: "Debtor User" },
    creditor: { id: "owner-1", name: "Owner" },
    amount: Object.assign(new Prisma.Decimal("50"), {}),
    debtorAccountId: "debtor-acc",
    debtorCategoryId: "debtor-cat",
    debtorTransactionId: null,
    creditorTransactionId: null,
    note: null,
    paymentInfo: null,
    approvedAt: null,
    sharedExpenseParticipant: debtRow(),
    ...overrides
  };
}

/** Arranges every mocked read/write so a default approval succeeds; tests override single pieces. */
function arrangeApproval(options: { debtCurrency?: string; accounts?: { debtor: string; creditor: string }; request?: Record<string, unknown> } = {}) {
  const debtCurrency = options.debtCurrency ?? "USD";
  const accounts = options.accounts ?? { debtor: debtCurrency, creditor: debtCurrency };
  prismaMock.settlementRequest.findFirst.mockResolvedValue(
    pendingSettlementRequest({
      sharedExpenseParticipant: debtRow({ currency: debtCurrency }),
      ...options.request
    }) as never
  );
  prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 1 } as never);
  prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: 1 } as never);
  prismaMock.sharedExpenseParticipant.findUniqueOrThrow.mockResolvedValue(
    debtRow({ currency: debtCurrency, paidAmount: new Prisma.Decimal("50") }) as never
  );
  prismaMock.settlementRequest.findUniqueOrThrow.mockResolvedValue(
    pendingSettlementRequest({ status: "approved" }) as never
  );
  assertSettlementAccountMock
    .mockResolvedValueOnce({ currency: accounts.debtor } as never)
    .mockResolvedValueOnce({ currency: accounts.creditor } as never);
  assertSettlementCategoryMock.mockResolvedValue(undefined as never);
  resolveSettlementExpenseOffsetCategoryIdMock.mockResolvedValue(null);
  prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: null } as never);
  resolveTransactionCurrencyFieldsMock.mockResolvedValue({
    executionCurrency: debtCurrency,
    exchangeRate: 1,
    amountInPreferredCurrency: new Prisma.Decimal("50"),
    valueCurrency: "USD"
  });
  prismaMock.transaction.create
    .mockResolvedValueOnce({ id: "debtor-txn" } as never)
    .mockResolvedValueOnce({ id: "creditor-txn" } as never);
  prismaMock.transactionRelation.createMany.mockResolvedValue({ count: 2 } as never);
  prismaMock.sharedExpenseParticipant.count.mockResolvedValue(0);
  prismaMock.sharedExpense.update.mockResolvedValue({} as never);
}
const approval = { accountId: "creditor-acc", categoryId: "creditor-cat" };

describe("approveSettlement", () => {
  it("throws a 404 when there's no matching pending or approved request", async () => {
    prismaMock.settlementRequest.findFirst.mockResolvedValue(null);

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toThrow("Settlement request not found");
  });

  it("approves in one Serializable transaction and maps P2034 to 409", async () => {
    arrangeApproval();
    await approveSettlement("owner-1", "sr-1", approval);
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });

    arrangeApproval();
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })
    );
    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toMatchObject({
      statusCode: 409,
      message: "The debt changed while approving; please retry"
    });
  });

  it("answers 409 already approved when a retry hits an approved request, creating nothing", async () => {
    prismaMock.settlementRequest.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "sr-1" } as never);

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toMatchObject({
      statusCode: 409,
      message: "This settlement request was already approved"
    });
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
    expect(prismaMock.settlementRequest.updateMany).not.toHaveBeenCalled();
  });

  it("throws a 400 when the settlement direction no longer matches the debt", async () => {
    arrangeApproval({
      request: {
        sharedExpenseParticipant: debtRow({
          sharedExpense: {
            ownerUserId: "owner-1",
            title: "Dinner",
            transaction: { type: "income" as const, groupId: null }
          }
        })
      }
    });

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toThrow(
      "Settlement request does not match the current debt direction"
    );
  });

  it("throws a 400 naming the remaining balance when the request now exceeds it", async () => {
    arrangeApproval({ request: { amount: new Prisma.Decimal("500") } });

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toThrow("exceeds the remaining balance of 100 USD");
    expect(prismaMock.settlementRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
  });

  it("states a zero balance distinctly when the debt was settled directly, changing nothing", async () => {
    arrangeApproval({
      request: { sharedExpenseParticipant: debtRow({ paidAmount: new Prisma.Decimal("100"), status: "paid" }) }
    });

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining("no remaining balance")
    });
    expect(prismaMock.sharedExpenseParticipant.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
  });

  it("rejects a second partial request that exceeds what the first left, never adjusting the amount", async () => {
    arrangeApproval({
      request: {
        amount: new Prisma.Decimal("60"),
        sharedExpenseParticipant: debtRow({ paidAmount: new Prisma.Decimal("50"), status: "partial" })
      }
    });

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toThrow("exceeds the remaining balance of 50 USD");
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
  });

  it("creates the debtor/creditor pair, links them and settles the expense inside the transaction", async () => {
    arrangeApproval();

    const result = await approveSettlement("owner-1", "sr-1", approval);

    expect(prismaMock.transaction.create).toHaveBeenCalledTimes(2);
    const [debtorCall, creditorCall] = prismaMock.transaction.create.mock.calls.map(([args]) => args.data);
    expect(debtorCall).toMatchObject({ userId: "user-1", type: "expense", accountId: "debtor-acc", categoryId: "debtor-cat" });
    expect(creditorCall).toMatchObject({ userId: "owner-1", type: "income", accountId: "creditor-acc", categoryId: "creditor-cat" });
    expect(prismaMock.transactionRelation.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ transactionId: "debtor-txn", relatedTransactionId: "creditor-txn" }),
          expect.objectContaining({ transactionId: "creditor-txn", relatedTransactionId: "debtor-txn" })
        ])
      })
    );
    expect(prismaMock.settlementRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ debtorTransactionId: "debtor-txn", creditorTransactionId: "creditor-txn" })
      })
    );
    expect(prismaMock.sharedExpense.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "settled" } })
    );
    expect(createNotificationsMock).toHaveBeenCalledTimes(1);
    const [, [approved]] = createNotificationsMock.mock.calls[0]!;
    expect(approved).toMatchObject({ userId: "user-1", type: "settlement_approved", metadata: { debtorTransactionId: "debtor-txn" } });
    expect(JSON.stringify(approved!.metadata)).not.toMatch(/creditor(Transaction|Account|Category)|creditor-txn|creditor-acc/);
    expect(result.debt.outstandingAmount).toEqual(new Prisma.Decimal("50"));
  });

  it("looks up exchange rates before the database transaction opens", async () => {
    arrangeApproval();
    const order: string[] = [];
    resolveTransactionCurrencyFieldsMock.mockImplementation(async () => {
      order.push("rate");
      return { executionCurrency: "USD", exchangeRate: 1, amountInPreferredCurrency: new Prisma.Decimal("50"), valueCurrency: "USD" };
    });
    const realTransaction = prismaMock.$transaction.getMockImplementation();
    prismaMock.$transaction.mockImplementation(((cb: never, ...rest: never[]) => {
      order.push("tx");
      return (realTransaction as (...args: unknown[]) => unknown)(cb, ...rest);
    }) as never);

    await approveSettlement("owner-1", "sr-1", approval);

    expect(order.indexOf("rate")).toBeLessThan(order.indexOf("tx"));
  });

  it("rolls back by throwing before any transaction is created when the creditor account is invalid", async () => {
    arrangeApproval();
    assertSettlementAccountMock.mockReset();
    assertSettlementAccountMock
      .mockResolvedValueOnce({ currency: "USD" } as never)
      .mockRejectedValueOnce(new HttpError(400, "Account does not exist or is archived"));

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
    expect(createNotificationsMock).not.toHaveBeenCalled();
  });

  it("explains a debtor-side account failure to the creditor without ids", async () => {
    arrangeApproval();
    assertSettlementAccountMock.mockReset();
    assertSettlementAccountMock.mockRejectedValueOnce(new HttpError(400, "Account does not exist or is archived"));

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toMatchObject({
      statusCode: 400,
      side: "requester",
      message: expect.not.stringContaining("debtor-acc")
    });
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
  });

  it("revalidates the debtor's stored expense category and fails with a requester message", async () => {
    arrangeApproval();
    assertSettlementCategoryMock.mockReset();
    assertSettlementCategoryMock.mockRejectedValueOnce(new HttpError(400, "Category does not exist or is archived"));

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toMatchObject({
      side: "requester",
      message: expect.stringContaining("expense category is no longer available")
    });
    expect(assertSettlementCategoryMock).toHaveBeenCalledWith(expect.anything(), "user-1", "debtor-cat", "expense", null);
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
  });

  it("throws 409 when the request was claimed by someone else", async () => {
    arrangeApproval();
    prismaMock.settlementRequest.updateMany.mockResolvedValue({ count: 0 } as never);

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.sharedExpenseParticipant.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
  });

  it("throws 409 when paidAmount no longer matches what was read", async () => {
    arrangeApproval();
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 0 } as never);

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
  });

  it("strips the counterparty's ledger references from the approval response", async () => {
    arrangeApproval();
    prismaMock.settlementRequest.findUniqueOrThrow.mockResolvedValue(
      pendingSettlementRequest({
        sharedExpenseParticipantId: "debt-1",
        debtorAccountAmount: new Prisma.Decimal("50"),
        creditorAccountId: "creditor-acc",
        debtorTransactionId: "debtor-txn",
        creditorTransactionId: "creditor-txn"
      }) as never
    );

    const result = await approveSettlement("owner-1", "sr-1", approval);

    expect(result.settlementRequest).toMatchObject({ creditorAccountId: "creditor-acc", creditorTransactionId: "creditor-txn" });
    for (const field of ["debtorAccountId", "debtorAccountAmount", "debtorCategoryId", "debtorTransactionId"]) {
      expect(result.settlementRequest).not.toHaveProperty(field);
    }
  });
});

describe("approveSettlement applied amounts", () => {
  it("copies the settlement amount to both sides for matching currencies", async () => {
    arrangeApproval({ accounts: { debtor: "USD", creditor: "USD" } });

    await approveSettlement("owner-1", "sr-1", approval);

    const [debtorCall, creditorCall] = prismaMock.transaction.create.mock.calls.map(
      ([args]) => args.data as unknown as Record<string, Prisma.Decimal>
    );
    expect(debtorCall?.accountAmount?.toFixed()).toBe("50");
    expect(creditorCall?.accountAmount?.toFixed()).toBe("50");
  });

  it("applies the stored debtorAccountAmount to the debtor transaction for a cross-currency debtor account", async () => {
    arrangeApproval({ accounts: { debtor: "MXN", creditor: "USD" }, request: { debtorAccountAmount: new Prisma.Decimal("850") } });

    await approveSettlement("owner-1", "sr-1", approval);

    const debtorData = prismaMock.transaction.create.mock.calls[0]?.[0].data as unknown as Record<string, Prisma.Decimal>;
    expect(debtorData.accountAmount?.toFixed()).toBe("850");
  });

  it("rejects approval into an account in another currency without accountAmount, naming it", async () => {
    arrangeApproval({ accounts: { debtor: "USD", creditor: "MXN" } });

    await expect(approveSettlement("owner-1", "sr-1", approval)).rejects.toMatchObject({
      statusCode: 400,
      side: "you",
      details: { issues: { fieldErrors: { accountAmount: expect.any(Array) } } }
    });
    expect(prismaMock.transaction.create).not.toHaveBeenCalled();
  });

  it("persists the creditor's stated accountAmount for a cross-currency account", async () => {
    arrangeApproval({ accounts: { debtor: "USD", creditor: "MXN" } });

    await approveSettlement("owner-1", "sr-1", { ...approval, accountAmount: "850" });

    const creditorData = prismaMock.transaction.create.mock.calls[1]?.[0].data as unknown as Record<string, Prisma.Decimal>;
    expect(creditorData.accountAmount?.toFixed()).toBe("850");
  });

  it.each(["BTC", "KWD"])("accepts approving a %s settlement", async (currency) => {
    arrangeApproval({ debtCurrency: currency });
    await expect(approveSettlement("owner-1", "sr-1", approval)).resolves.toMatchObject({
      debt: { outstandingAmount: new Prisma.Decimal("50") }
    });
  });
});

describe("approveBatchSettlements", () => {
  it("approves each entry on its own and reports per-entry results", async () => {
    arrangeApproval();

    const results = await approveBatchSettlements("owner-1", [{ settlementRequestId: "sr-1", ...approval }]);

    expect(results).toEqual([expect.objectContaining({ status: "approved", settlementRequestId: "sr-1" })]);
  });

  it("continues after a failed entry and reports its message and status", async () => {
    arrangeApproval();
    prismaMock.settlementRequest.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValue(pendingSettlementRequest() as never);

    const results = await approveBatchSettlements("owner-1", [
      { settlementRequestId: "missing", ...approval },
      { settlementRequestId: "sr-1", ...approval }
    ]);

    expect(results[0]).toMatchObject({ status: "failed", settlementRequestId: "missing", statusCode: 404 });
    expect(results[1]).toMatchObject({ status: "approved", settlementRequestId: "sr-1" });
    expect(prismaMock.transaction.create).toHaveBeenCalledTimes(2);
  });

  it("reports an unexpected error generically without leaking its message", async () => {
    prismaMock.settlementRequest.findFirst.mockRejectedValue(new Error("db password leaked"));

    const [result] = await approveBatchSettlements("owner-1", [{ settlementRequestId: "sr-1", ...approval }]);

    expect(result).toMatchObject({ status: "failed", statusCode: 500 });
    expect(JSON.stringify(result)).not.toContain("leaked");
  });
});

describe("settleDebtDirectly compare-and-set", () => {
  it("throws 409 when the paid amount changed under it", async () => {
    prismaMock.sharedExpenseParticipant.findFirst.mockResolvedValue(debtRow() as never);
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 0 } as never);

    await expect(settleDebtDirectly("owner-1", "debt-1")).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.settlementRequest.create).not.toHaveBeenCalled();
  });
});
