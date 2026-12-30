import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { assertGroupRelations, assertOwnedRelations } from "../transactionValidation.service.js";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../transactionValidation.service.js", () => ({
  assertExpenseOffsetAllowed: vi.fn(),
  assertGroupRelations: vi.fn(),
  assertOwnedRelations: vi.fn(),
  assertTransferAllowed: vi.fn(),
  findAccountCurrencies: vi.fn(),
  resolveCreditCardKind: vi.fn()
}));

vi.mock("../../../shared-expenses/services/apply.service.js", () => ({
  applySharedExpenseToTransaction: vi.fn()
}));

vi.mock("../../utils/transactionCurrency.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resolveTransactionCurrencyFields: vi.fn()
}));

const { findAccountCurrencies, resolveCreditCardKind } = await import("../transactionValidation.service.js");

const findAccountCurrenciesMock = vi.mocked(findAccountCurrencies);
const resolveCreditCardKindMock = vi.mocked(resolveCreditCardKind);

const { applySharedExpenseToTransaction } = await import(
  "../../../shared-expenses/services/apply.service.js"
);

const { resolveTransactionCurrencyFields } = await import(
  "../../utils/transactionCurrency.js"
);

const applySharedExpenseMock = vi.mocked(applySharedExpenseToTransaction);
const resolveTransactionCurrencyFieldsMock = vi.mocked(
  resolveTransactionCurrencyFields
);

const { updateTransaction } = await import("../update.service.js");

function existingTransaction(overrides: Record<string, unknown> = {}) {
  return {
    id: "txn-1",
    userId: "user-1",
    type: "expense",
    accountId: "acc-1",
    transferToAccountId: null,
    groupId: null,
    categoryId: "cat-1",
    expenseOffsetCategoryId: null,
    executionCurrency: "USD",
    amount: new Prisma.Decimal("100"),
    exchangeRate: new Prisma.Decimal("1"),
    accountAmount: new Prisma.Decimal("100"),
    destinationAmount: null,
    feeAmount: null,
    feeCurrency: null,
    date: new Date("2026-11-05T00:00:00.000Z"),
    sharedExpense: null,
    ...overrides
  };
}

function mockTx(overrides: Record<string, unknown> = {}) {
  return {
    transaction: {
      update: vi.fn().mockResolvedValue({ id: "txn-1", type: "expense", amount: 50 })
    },
    providerImportedTransaction: { findMany: vi.fn().mockResolvedValue([]) },
    transactionCorrection: { create: vi.fn() },
    sharedExpense: { updateMany: vi.fn() },
    ...overrides
  };
}

beforeEach(() => {
  resolveCreditCardKindMock.mockReset();
  resolveCreditCardKindMock.mockResolvedValue(null);
  prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "USD" } as never);
  findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: null });
});

describe("updateTransaction", () => {
  it("throws a 404 when not owned by the user", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(null);

    await expect(
      updateTransaction("user-1", "txn-1", { amount: "50" })
    ).rejects.toThrow("Transaction not found");
  });

  it("looks the transaction up scoped to the caller so another user's id is not found", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(null);

    await expect(
      updateTransaction("other-user", "txn-1", { name: "x" })
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.transaction.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "txn-1", userId: "other-user" } })
    );
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  describe("amount vs participant shares", () => {
    const shared = (...shares: number[]) =>
      existingTransaction({
        sharedExpense: {
          participants: shares.map((s) => ({ shareAmount: new Prisma.Decimal(s) }))
        }
      }) as never;

    it("rejects an amount below the shares with a 400 on amount", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(shared(60, 30));

      await expect(
        updateTransaction("user-1", "txn-1", { amount: "89.99" })
      ).rejects.toMatchObject({
        statusCode: 400,
        details: { issues: { fieldErrors: { amount: [expect.any(String)] } } }
      });
    });

    it("allows an amount equal to the shares", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(shared(60, 30));
      const tx = mockTx();
      (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
        (arg as (tx: unknown) => unknown)(tx)
      );

      await updateTransaction("user-1", "txn-1", { amount: "90" });

      expect(tx.transaction.update).toHaveBeenCalled();
    });

    it("does not apply to an unshared transaction", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction() as never);
      const tx = mockTx();
      (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
        (arg as (tx: unknown) => unknown)(tx)
      );

      await updateTransaction("user-1", "txn-1", { amount: "1" });

      expect(tx.transaction.update).toHaveBeenCalled();
    });
  });

  it("recomputes amountInPreferredCurrency from the existing exchange rate when only amount changes", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(
      existingTransaction() as never
    );
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await updateTransaction("user-1", "txn-1", { amount: "50" });

    expect(resolveTransactionCurrencyFieldsMock).not.toHaveBeenCalled();
    expect(tx.transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ amountInPreferredCurrency: new Prisma.Decimal("50") })
      })
    );
  });

  it.each([
    ["2026-11-05", "America/Mexico_City", null, "2026-11-05T18:00:00.000Z"],
    ["2026-11-05", undefined, "Pacific/Tongatapu", "2026-11-04T23:00:00.000Z"],
    ["2026-11-05", undefined, null, "2026-11-05T12:00:00.000Z"],
    ["2026-11-05", "UTC", "Pacific/Tongatapu", "2026-11-05T12:00:00.000Z"],
    ["2026-11-05T14:30:00-06:00", "Pacific/Tongatapu", null, "2026-11-05T20:30:00.000Z"]
  ])("stores date %s (request zone %s, profile %s) as %s", async (input, timeZone, profileZone, expected) => {
    prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction() as never);
    prismaMock.user.findUnique.mockResolvedValue({ timeZone: profileZone } as never);
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await updateTransaction("user-1", "txn-1", { date: input, timeZone });

    const data = tx.transaction.update.mock.calls[0]?.[0].data as { date: Date };
    expect(data.date.toISOString()).toBe(expected);
    expect(data).not.toHaveProperty("timeZone");
  });

  it("does not pass date to prisma when the update omits it", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction() as never);
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await updateTransaction("user-1", "txn-1", { name: "Renamed" });

    const data = tx.transaction.update.mock.calls[0]?.[0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty("date");
  });

  describe("category re-validation", () => {
    const runUpdate = async (body: Record<string, unknown>) => {
      prismaMock.transaction.findFirst.mockResolvedValue(
        existingTransaction({ groupId: "g1", categoryId: "archived-cat" }) as never
      );
      const tx = mockTx();
      (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
        typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
      );
      vi.mocked(assertGroupRelations).mockClear();
      await updateTransaction("user-1", "txn-1", body);
      return vi.mocked(assertGroupRelations).mock.calls[0]?.[1];
    };

    it("does not re-validate a stored (possibly archived) category on an unrelated edit", async () => {
      expect(await runUpdate({ name: "Renamed" })).toMatchObject({ groupId: "g1", categoryId: undefined });
    });

    it("validates the category when it is changed", async () => {
      expect(await runUpdate({ categoryId: "cat-2" })).toMatchObject({ categoryId: "cat-2" });
    });

    it("does not re-check the existing (possibly archived) group on an unrelated edit or when the same group is sent", async () => {
      expect(await runUpdate({ name: "Renamed" })).toMatchObject({ groupId: "g1", groupUnchanged: true });
      expect(await runUpdate({ groupId: "g1" })).toMatchObject({ groupId: "g1", groupUnchanged: true });
    });

    it("runs the full group check when sharedExpense input is present", async () => {
      expect(
        await runUpdate({ name: "x", sharedExpense: { enabled: false } } as never)
      ).toMatchObject({ groupId: "g1", groupUnchanged: false });
    });

    it("checks the group when it is changed", async () => {
      expect(await runUpdate({ groupId: "g2" })).toMatchObject({ groupId: "g2", groupUnchanged: false });
    });

    it("validates the stored category against a newly chosen group", async () => {
      expect(await runUpdate({ groupId: "g2" })).toMatchObject({ groupId: "g2", categoryId: "archived-cat" });
    });

    describe("removing the group", () => {
      const runRemoval = async (body: Record<string, unknown>) => {
        prismaMock.transaction.findFirst.mockResolvedValue(
          existingTransaction({ groupId: "g1", categoryId: "group-cat" }) as never
        );
        const tx = mockTx();
        (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
          typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
        );
        await updateTransaction("user-1", "txn-1", body);
        return tx.transaction.update.mock.calls[0]?.[0].data;
      };

      it("clears the group-scoped category when no category is supplied", async () => {
        const data = await runRemoval({ groupId: null });
        expect(data).toMatchObject({ groupId: null, categoryId: null });
      });

      it("also clears the group-scoped expense offset category unless one is supplied", async () => {
        prismaMock.transaction.findFirst.mockResolvedValue(
          existingTransaction({ groupId: "g1", categoryId: "group-cat", expenseOffsetCategoryId: "group-offset" }) as never
        );
        const tx = mockTx();
        (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
          typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
        );
        await updateTransaction("user-1", "txn-1", { groupId: null });
        expect(tx.transaction.update.mock.calls[0]?.[0].data).toMatchObject({
          categoryId: null,
          expenseOffsetCategoryId: null
        });
        expect(vi.mocked(assertOwnedRelations).mock.calls.at(-1)?.[1]).toMatchObject({
          expenseOffsetCategoryId: null
        });
      });

      it("keeps a supplied personal category", async () => {
        const data = await runRemoval({ groupId: null, categoryId: "personal-cat" });
        expect(data).toMatchObject({ groupId: null, categoryId: "personal-cat" });
      });

      it("does not touch the category when the group is unchanged or being set", async () => {
        expect(await runRemoval({ name: "x" })).not.toHaveProperty("categoryId");
        expect(await runRemoval({ groupId: "g2" })).not.toHaveProperty("categoryId");
      });
    });
  });

  it("recomputes full currency fields via the live rate when executionCurrency changes", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(
      existingTransaction() as never
    );
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({
      preferredCurrency: null
    } as never);
    resolveTransactionCurrencyFieldsMock.mockResolvedValue({
      executionCurrency: "MXN",
      exchangeRate: 17,
      amountInPreferredCurrency: new Prisma.Decimal("1700"), valueCurrency: "USD"
    });
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await updateTransaction("user-1", "txn-1", { executionCurrency: "MXN", accountAmount: "1700" });

    expect(resolveTransactionCurrencyFieldsMock).toHaveBeenCalled();
  });

  it("keeps a record saved without a price empty when only the amount changes", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction({ exchangeRate: null }) as never);
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "MXN" } as never);
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      (arg as (tx: unknown) => unknown)(tx)
    );

    await updateTransaction("user-1", "txn-1", { amount: "50", accountAmount: "50" });

    expect(tx.transaction.update.mock.calls[0]![0].data).toMatchObject({ amountInPreferredCurrency: null });
    expect(resolveTransactionCurrencyFieldsMock).not.toHaveBeenCalled();
  });

  describe("sharedExpense", () => {
    const useTx = (tx: unknown) =>
      (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
        typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
      );
    const sharing = { enabled: true, participants: [{ userId: "user-2", share: "10" }] } as never;

    it("applies sharedExpense inside the same transaction with the previous type", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction() as never);
      const tx = mockTx();
      useTx(tx);

      await updateTransaction("user-1", "txn-1", { name: "x", sharedExpense: sharing });

      expect(applySharedExpenseMock).toHaveBeenCalledWith(
        tx,
        "user-1",
        expect.objectContaining({ id: "txn-1" }),
        "expense",
        sharing,
        undefined
      );
    });

    it("does not pre-reject a lowered amount when the same request resends the shares", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(
        existingTransaction({
          sharedExpense: { id: "se-1", participants: [{ shareAmount: new Prisma.Decimal(90), settlementRequests: [] }] }
        }) as never
      );
      useTx(mockTx());

      await expect(updateTransaction("user-1", "txn-1", { amount: "50", sharedExpense: sharing })).resolves.toBeDefined();
    });

    it("re-applies sharing when the amount of a shared transaction changes", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(
        existingTransaction({ sharedExpense: { id: "se-1", participants: [] } }) as never
      );
      useTx(mockTx());

      await updateTransaction("user-1", "txn-1", { amount: "75" });

      expect(applySharedExpenseMock).toHaveBeenCalledWith(expect.anything(), "user-1", expect.anything(), "expense", undefined, undefined);
    });

    it("re-applies sharing when the type of a shared transaction changes (flip or transfer)", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(
        existingTransaction({ sharedExpense: { id: "se-1", participants: [] } }) as never
      );
      useTx(mockTx({ transaction: { update: vi.fn().mockResolvedValue({ id: "txn-1", type: "transfer" }) } }));

      await updateTransaction("user-1", "txn-1", { type: "transfer" });

      expect(applySharedExpenseMock).toHaveBeenCalledWith(expect.anything(), "user-1", expect.objectContaining({ type: "transfer" }), "expense", undefined, undefined);
    });

    it("refuses a currency change that leaves shares in the old currency", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(
        existingTransaction({ executionCurrency: "USD", sharedExpense: { id: "se-1", participants: [{ id: "p-1", shareAmount: new Prisma.Decimal(10), paidAmount: new Prisma.Decimal(0), settlementRequests: [] }] } }) as never
      );

      await expect(updateTransaction("user-1", "txn-1", { executionCurrency: "MXN" })).rejects.toMatchObject({
        statusCode: 400,
        details: { issues: { fieldErrors: { executionCurrency: [expect.any(String)] } } }
      });
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("skips the helper for an unrelated edit of a shared transaction", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(
        existingTransaction({ sharedExpense: { id: "se-1", participants: [] } }) as never
      );
      useTx(mockTx());

      await updateTransaction("user-1", "txn-1", { notes: "n" });

      expect(applySharedExpenseMock).not.toHaveBeenCalled();
    });

    it("lets a guard failure from the helper abort the update", async () => {
      prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction() as never);
      useTx(mockTx());
      applySharedExpenseMock.mockRejectedValueOnce(Object.assign(new Error("blocked"), { statusCode: 400 }));

      await expect(updateTransaction("user-1", "txn-1", { sharedExpense: { enabled: false } })).rejects.toThrow("blocked");
    });
  });
});

describe("updateTransaction account re-validation", () => {
  const runUpdate = async (body: Record<string, unknown>) => {
    prismaMock.transaction.findFirst.mockResolvedValue(
      existingTransaction({ type: "transfer", accountId: "archived-1", transferToAccountId: "archived-2", categoryId: null }) as never
    );
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );
    vi.mocked(assertOwnedRelations).mockClear();
    await updateTransaction("user-1", "txn-1", body);
    return vi.mocked(assertOwnedRelations).mock.calls[0]?.[1];
  };

  it("does not re-validate stored (possibly archived) accounts on an unrelated edit or when the same ids are resent", async () => {
    const edit = await runUpdate({ name: "Renamed" });
    expect(edit?.accountId).toBeUndefined();
    expect(edit?.transferToAccountId).toBeUndefined();
    const resent = await runUpdate({ accountId: "archived-1", transferToAccountId: "archived-2" });
    expect(resent?.accountId).toBeUndefined();
    expect(resent?.transferToAccountId).toBeUndefined();
  });

  it("validates a changed account or destination account", async () => {
    expect(await runUpdate({ accountId: "acc-9" })).toMatchObject({ accountId: "acc-9" });
    expect(await runUpdate({ transferToAccountId: "acc-8" })).toMatchObject({ transferToAccountId: "acc-8" });
  });
});

describe("updateTransaction category link re-validation", () => {
  const runUpdate = async (existing: Record<string, unknown>, body: Record<string, unknown>) => {
    prismaMock.transaction.findFirst.mockResolvedValue(
      existingTransaction({ type: "income", categoryId: "arch-cat", expenseOffsetCategoryId: "arch-off", ...existing }) as never
    );
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );
    vi.mocked(assertOwnedRelations).mockClear();
    vi.mocked(assertGroupRelations).mockClear();
    await updateTransaction("user-1", "txn-1", body);
    return {
      owned: vi.mocked(assertOwnedRelations).mock.calls[0]?.[1],
      group: vi.mocked(assertGroupRelations).mock.calls[0]?.[1]
    };
  };

  it.each([
    ["categoryId", "arch-cat", "cat-2"],
    ["expenseOffsetCategoryId", "arch-off", "off-2"]
  ])("personal %s: unchanged skips the archived check, changed is validated", async (field, stored, other) => {
    const same = await runUpdate({}, { [field]: stored });
    expect(same.owned?.[field as "categoryId"]).toBeUndefined();
    const unrelated = await runUpdate({}, { name: "Renamed", groupId: null });
    expect(unrelated.owned?.[field as "categoryId"]).toBeUndefined();
    const changed = await runUpdate({}, { [field]: other });
    expect(changed.owned?.[field as "categoryId"]).toBe(other);
  });

  it.each([
    ["categoryId", "categoryUnchanged", "arch-cat", "cat-2"],
    ["expenseOffsetCategoryId", "expenseOffsetUnchanged", "arch-off", "off-2"]
  ])("group %s: unchanged is flagged, changed or moved to another group is not", async (field, flag, stored, other) => {
    const group = { groupId: "g1" };
    expect((await runUpdate(group, { name: "x" })).group).toMatchObject({ [flag]: true });
    expect((await runUpdate(group, { [field]: stored })).group).toMatchObject({ [flag]: true });
    expect((await runUpdate(group, { [field]: other })).group).toMatchObject({ [flag]: false });
    expect((await runUpdate(group, { groupId: "g2" })).group).toMatchObject({ [flag]: false });
  });
});

describe("updateTransaction applied amounts and corrections", () => {
  const useTx = (tx: unknown) =>
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );
  const crossCurrencyTransfer = () =>
    existingTransaction({
      type: "transfer",
      transferToAccountId: "acc-2",
      destinationAmount: new Prisma.Decimal("1700")
    }) as never;

  beforeEach(() => {
    findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: "MXN" });
  });

  it("rejects an amount change on a cross-currency transfer that does not restate destinationAmount", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(crossCurrencyTransfer());
    const tx = mockTx();
    useTx(tx);

    await expect(updateTransaction("user-1", "txn-1", { amount: "90" })).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { destinationAmount: expect.any(Array) } } }
    });
    expect(tx.transaction.update).not.toHaveBeenCalled();
  });

  it("persists a restated destinationAmount and records one correction with exact strings", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(crossCurrencyTransfer());
    const tx = mockTx({
      transaction: {
        update: vi.fn().mockResolvedValue({
          id: "txn-1",
          type: "transfer",
          amount: new Prisma.Decimal("100"),
          executionCurrency: "USD",
          accountId: "acc-1",
          transferToAccountId: "acc-2",
          accountAmount: new Prisma.Decimal("100"),
          destinationAmount: new Prisma.Decimal("1690"),
          feeAmount: null,
          feeCurrency: null,
          date: new Date("2026-11-05T00:00:00.000Z")
        })
      }
    });
    useTx(tx);

    await updateTransaction("user-1", "txn-1", { destinationAmount: "1690" });

    const data = tx.transaction.update.mock.calls[0]?.[0].data as Record<string, Prisma.Decimal>;
    expect(data.destinationAmount?.toFixed()).toBe("1690");
    expect(tx.transactionCorrection.create).toHaveBeenCalledTimes(1);
    const row = tx.transactionCorrection.create.mock.calls[0]?.[0].data as {
      action: string;
      userId: string;
      transactionId: string;
      previous: { destinationAmount: string };
      corrected: { destinationAmount: string };
    };
    expect(row).toMatchObject({ action: "update", userId: "user-1", transactionId: "txn-1" });
    expect(row.previous.destinationAmount).toBe("1700");
    expect(row.corrected.destinationAmount).toBe("1690");
  });

  it("re-resolves a same-currency edit by copying the new amount", async () => {
    findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: null });
    prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction() as never);
    const tx = mockTx();
    useTx(tx);

    await updateTransaction("user-1", "txn-1", { amount: "42.5" });

    const data = tx.transaction.update.mock.calls[0]?.[0].data as Record<string, Prisma.Decimal>;
    expect(data.accountAmount?.toFixed()).toBe("42.5");
  });

  it("validates the merged fee state on update", async () => {
    findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: null });
    prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction() as never);
    useTx(mockTx());

    await expect(updateTransaction("user-1", "txn-1", { feeAmount: "1" })).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { feeCurrency: expect.any(Array) } } }
    });
  });

  it("clears a stored fee with nulls and records a correction", async () => {
    findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: null });
    prismaMock.transaction.findFirst.mockResolvedValue(
      existingTransaction({ feeAmount: new Prisma.Decimal("2"), feeCurrency: "USD" }) as never
    );
    const tx = mockTx({ transaction: { update: vi.fn().mockResolvedValue(existingTransaction()) } });
    useTx(tx);

    await updateTransaction("user-1", "txn-1", { feeAmount: null, feeCurrency: null });

    const data = tx.transaction.update.mock.calls[0]?.[0].data as Record<string, unknown>;
    expect(data.feeAmount).toBeNull();
    expect(data.feeCurrency).toBeNull();
    expect(tx.transactionCorrection.create).toHaveBeenCalledTimes(1);
  });

  it("rejects clearing only one half of a stored fee", async () => {
    findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: null });
    prismaMock.transaction.findFirst.mockResolvedValue(
      existingTransaction({ feeAmount: new Prisma.Decimal("2"), feeCurrency: "USD" }) as never
    );
    useTx(mockTx());

    await expect(updateTransaction("user-1", "txn-1", { feeAmount: null })).rejects.toMatchObject({
      statusCode: 400
    });
  });

  it("writes no correction for a description-only edit", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction() as never);
    const tx = mockTx({
      transaction: {
        update: vi.fn().mockResolvedValue(existingTransaction({ name: "Renamed" }))
      }
    });
    useTx(tx);

    await updateTransaction("user-1", "txn-1", { name: "Renamed" });

    expect(tx.transactionCorrection.create).not.toHaveBeenCalled();
    expect(findAccountCurrenciesMock).not.toHaveBeenCalled();
  });

  it("fails the update when the correction row cannot be written", async () => {
    findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: null });
    prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction() as never);
    const tx = mockTx({
      transaction: {
        update: vi.fn().mockResolvedValue(existingTransaction({ amount: new Prisma.Decimal("5") }))
      },
      transactionCorrection: { create: vi.fn().mockRejectedValue(new Error("insert failed")) }
    });
    useTx(tx);

    await expect(updateTransaction("user-1", "txn-1", { amount: "5" })).rejects.toThrow("insert failed");
  });
});

describe("updateTransaction creditCardKind", () => {
  function setup(existingOverrides: Record<string, unknown>) {
    prismaMock.transaction.findFirst.mockResolvedValue(existingTransaction(existingOverrides) as never);
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)(
      (arg: unknown) => (typeof arg === "function" ? (arg as (t: unknown) => unknown)(tx) : Promise.resolve(arg))
    );
    return tx;
  }

  it.each([{ name: "Renamed" }, { creditCardKind: null }])("keeps the kind of card income whose card was deleted (%o)", async (input) => {
    const tx = setup({ type: "income", accountId: null, creditCardKind: "payment" });

    await updateTransaction("user-1", "txn-1", input);

    expect(resolveCreditCardKindMock).not.toHaveBeenCalled();
    expect(tx.transaction.update.mock.calls[0]?.[0].data).toMatchObject({ creditCardKind: "payment" });
  });

  it("drops the deleted-card mark when the income gets an account", async () => {
    const tx = setup({ type: "income", accountId: null, fromDeletedCard: true });

    await updateTransaction("user-1", "txn-1", { accountId: "acc-2" });

    expect(tx.transaction.update.mock.calls[0]?.[0].data).toMatchObject({ fromDeletedCard: false });
  });

  it("validates an explicit kind strictly against the merged type, account and offset category", async () => {
    const tx = setup({ type: "income", expenseOffsetCategoryId: "cat-9" });
    resolveCreditCardKindMock.mockResolvedValue("refund");

    await updateTransaction("user-1", "txn-1", { creditCardKind: "refund" });

    expect(resolveCreditCardKindMock).toHaveBeenCalledWith(
      "user-1",
      { type: "income", accountId: "acc-1", expenseOffsetCategoryId: "cat-9", creditCardKind: "refund" },
      { lenient: false }
    );
    expect(tx.transaction.update.mock.calls[0]?.[0].data).toMatchObject({ creditCardKind: "refund" });
  });

  it("re-checks a stored kind leniently and clears it when the transaction no longer qualifies", async () => {
    const tx = setup({ type: "income", creditCardKind: "payment" });

    await updateTransaction("user-1", "txn-1", { type: "expense" });

    expect(resolveCreditCardKindMock).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({ type: "expense", creditCardKind: "payment" }),
      { lenient: true }
    );
    expect(tx.transaction.update.mock.calls[0]?.[0].data).toMatchObject({ creditCardKind: null });
  });

  it("leaves creditCardKind out of the write when none is stored or sent", async () => {
    const tx = setup({});

    await updateTransaction("user-1", "txn-1", { name: "x" });

    expect(tx.transaction.update.mock.calls[0]?.[0].data).not.toHaveProperty("creditCardKind");
  });
});
