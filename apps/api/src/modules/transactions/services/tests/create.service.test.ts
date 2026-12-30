import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../transactionValidation.service.js", () => ({
  assertExpenseOffsetAllowed: vi.fn(),
  assertGroupRelations: vi.fn(),
  assertOwnedRelations: vi.fn(),
  assertTransferAllowed: vi.fn(),
  findAccountCurrencies: vi.fn(),
  resolveCreditCardKind: vi.fn()
}));

vi.mock("../../../shared-expenses/services/create.service.js", () => ({
  createSharedExpenseForTransaction: vi.fn()
}));

vi.mock("../../utils/transactionCurrency.js", () => ({
  resolveTransactionCurrencyFields: vi.fn()
}));

const { assertTransferAllowed, findAccountCurrencies } = await import(
  "../transactionValidation.service.js"
);

const findAccountCurrenciesMock = vi.mocked(findAccountCurrencies);

const { createSharedExpenseForTransaction } = await import(
  "../../../shared-expenses/services/create.service.js"
);

const { resolveTransactionCurrencyFields } = await import(
  "../../utils/transactionCurrency.js"
);

const assertTransferAllowedMock = vi.mocked(assertTransferAllowed);
const createSharedExpenseForTransactionMock = vi.mocked(
  createSharedExpenseForTransaction
);
const resolveTransactionCurrencyFieldsMock = vi.mocked(
  resolveTransactionCurrencyFields
);

const { createTransaction } = await import("../create.service.js");

function mockTx() {
  return {
    transaction: {
      create: vi.fn().mockResolvedValue({ id: "txn-1" }),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ id: "txn-1" })
    },
    user: { findUnique: vi.fn().mockResolvedValue({ timeZone: null }) }
  };
}

beforeEach(() => {
  findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: null, destinationCurrency: null });
});

describe("createTransaction with an idempotency key", () => {
  const body = { name: "Coffee", amount: "5", type: "expense" as const, date: "2024-01-01" };
  const requestHash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  const row = (hash = requestHash) => ({ requestHash: hash, transaction: { id: "txn-original" } }) as never;
  const uniqueViolation = new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });

  it("returns the original without writing on a replay", async () => {
    prismaMock.transactionIdempotencyKey.findUnique.mockResolvedValue(row());

    await expect(createTransaction("user-1", body, undefined, "key-1")).resolves.toEqual({ id: "txn-original" });

    expect(prismaMock.transactionIdempotencyKey.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId_key: { userId: "user-1", key: "key-1" } } })
    );
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a used key with a different payload", async () => {
    prismaMock.transactionIdempotencyKey.findUnique.mockResolvedValue(row("other"));

    await expect(createTransaction("user-1", body, undefined, "key-1")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("returns the winner when a concurrent twin took the key first", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: null } as never);
    prismaMock.transactionIdempotencyKey.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(row());
    prismaMock.$transaction.mockRejectedValue(uniqueViolation);

    await expect(createTransaction("user-1", body, undefined, "key-1")).resolves.toEqual({ id: "txn-original" });
  });

  it("rethrows a unique violation that no key explains", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: null } as never);
    prismaMock.transactionIdempotencyKey.findUnique.mockResolvedValue(null);
    prismaMock.$transaction.mockRejectedValue(uniqueViolation);

    await expect(createTransaction("user-1", body, undefined, "key-1")).rejects.toBe(uniqueViolation);
  });
});

describe("createTransaction", () => {
  it("runs all validation checks before creating", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({
      preferredCurrency: null
    } as never);
    resolveTransactionCurrencyFieldsMock.mockResolvedValue({
      executionCurrency: "USD",
      exchangeRate: 1,
      amountInPreferredCurrency: new Prisma.Decimal("100"),
      valueCurrency: "USD"
    });
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await createTransaction("user-1", {
      name: "Coffee",
      amount: "5",
      type: "expense",
      date: "2024-01-01"
    });

    expect(assertTransferAllowedMock).toHaveBeenCalled();
    expect(tx.transaction.create).toHaveBeenCalled();
    expect(createSharedExpenseForTransactionMock).not.toHaveBeenCalled();
  });

  it.each([
    ["2026-11-05", "2026-11-05T12:00:00.000Z"],
    ["2026-11-05T14:30:00-06:00", "2026-11-05T20:30:00.000Z"],
    ["2026-11-05T20:30:00.000Z", "2026-11-05T20:30:00.000Z"]
  ])("stores date %s as the UTC instant %s", async (input, expected) => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({
      preferredCurrency: null
    } as never);
    resolveTransactionCurrencyFieldsMock.mockResolvedValue({
      executionCurrency: "USD",
      exchangeRate: 1,
      amountInPreferredCurrency: new Prisma.Decimal("100"),
      valueCurrency: "USD"
    });
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await createTransaction("user-1", { name: "Coffee", amount: "5", type: "expense", date: input });

    const data = tx.transaction.create.mock.calls[0]?.[0].data as { date: Date };
    expect(data.date.toISOString()).toBe(expected);
  });

  it("creates the attached shared expense when sharedExpense is given", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({
      preferredCurrency: null
    } as never);
    resolveTransactionCurrencyFieldsMock.mockResolvedValue({
      executionCurrency: "USD",
      exchangeRate: 1,
      amountInPreferredCurrency: new Prisma.Decimal("100"),
      valueCurrency: "USD"
    });
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );

    await createTransaction("user-1", {
      name: "Dinner",
      amount: "100",
      type: "expense",
      date: "2024-01-01",
      sharedExpense: { title: "Dinner split", participants: [] }
    });

    expect(createSharedExpenseForTransactionMock).toHaveBeenCalled();
  });

  it("writes on the given tx and opens no transaction of its own", async () => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: null } as never);
    resolveTransactionCurrencyFieldsMock.mockResolvedValue({
      executionCurrency: "USD",
      exchangeRate: 1,
      amountInPreferredCurrency: new Prisma.Decimal("100"),
      valueCurrency: "USD"
    });
    prismaMock.$transaction.mockClear();
    const tx = mockTx();

    await createTransaction(
      "user-1",
      { name: "Coffee", amount: "5", type: "expense", date: "2024-01-01" },
      tx as never
    );

    expect(tx.transaction.create).toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});

describe("createTransaction date interpretation", () => {
  async function storedDate(date: string, options: { timeZone?: string; profileZone?: string | null } = {}) {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: null } as never);
    resolveTransactionCurrencyFieldsMock.mockResolvedValue({
      executionCurrency: "USD",
      exchangeRate: 1,
      amountInPreferredCurrency: new Prisma.Decimal("5"),
      valueCurrency: "USD"
    });
    const tx = mockTx();
    tx.user.findUnique.mockResolvedValue({ timeZone: options.profileZone ?? null });
    await createTransaction(
      "user-1",
      { name: "Coffee", amount: "5", type: "expense", date, timeZone: options.timeZone },
      tx as never
    );
    const data = tx.transaction.create.mock.calls[0]![0].data as { date: Date; timeZone?: string };
    expect(data).not.toHaveProperty("timeZone");
    return { stored: data.date.toISOString(), tx };
  }

  it("stores a bare date on the first of a month at local noon in UTC-6, inside that day", async () => {
    expect((await storedDate("2026-11-01", { timeZone: "America/Mexico_City" })).stored).toBe("2026-11-01T18:00:00.000Z");
  });

  it.each([
    ["America/Mexico_City", "2026-11-05T18:00:00.000Z"],
    ["UTC", "2026-11-05T12:00:00.000Z"],
    ["Pacific/Tongatapu", "2026-11-04T23:00:00.000Z"],
    ["America/Los_Angeles", "2026-11-05T20:00:00.000Z"]
  ])("converts a bare date in the request zone %s", async (timeZone, expected) => {
    expect((await storedDate("2026-11-05", { timeZone })).stored).toBe(expected);
  });

  it("converts across the Los Angeles DST days", async () => {
    expect((await storedDate("2026-03-08", { timeZone: "America/Los_Angeles" })).stored).toBe("2026-03-08T19:00:00.000Z");
    expect((await storedDate("2026-11-01", { timeZone: "America/Los_Angeles" })).stored).toBe("2026-11-01T20:00:00.000Z");
  });

  it("uses the profile zone when the request names none, then UTC", async () => {
    const withProfile = await storedDate("2026-11-05", { profileZone: "America/Mexico_City" });
    expect(withProfile.stored).toBe("2026-11-05T18:00:00.000Z");
    expect(withProfile.tx.user.findUnique).toHaveBeenCalledWith({ where: { id: "user-1" }, select: { timeZone: true } });
    expect((await storedDate("2026-11-05")).stored).toBe("2026-11-05T12:00:00.000Z");
  });

  it("lets the request zone win over the profile zone", async () => {
    expect((await storedDate("2026-11-05", { timeZone: "Pacific/Tongatapu", profileZone: "UTC" })).stored).toBe(
      "2026-11-04T23:00:00.000Z"
    );
  });

  it("keeps a datetime as given and skips the profile lookup", async () => {
    const { stored, tx } = await storedDate("2026-11-05T14:30:00-06:00", { timeZone: "Pacific/Tongatapu" });
    expect(stored).toBe("2026-11-05T20:30:00.000Z");
    expect(tx.user.findUnique).not.toHaveBeenCalled();
  });
});

describe("createTransaction applied amounts", () => {
  function setup() {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "MXN" } as never);
    resolveTransactionCurrencyFieldsMock.mockResolvedValue({
      executionCurrency: "USD",
      exchangeRate: 17,
      amountInPreferredCurrency: new Prisma.Decimal("1700"),
      valueCurrency: "USD"
    });
    const tx = mockTx();
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg: unknown) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(tx) : Promise.resolve(arg)
    );
    return tx;
  }

  it("persists a cross-currency transfer's stated destinationAmount and copies the source side", async () => {
    const tx = setup();
    findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: "MXN" });

    await createTransaction("user-1", {
      name: "Move",
      amount: "100",
      type: "transfer",
      date: "2024-01-01",
      accountId: "acc-usd",
      transferToAccountId: "acc-mxn",
      destinationAmount: "1712.50"
    });

    const data = tx.transaction.create.mock.calls[0]?.[0].data as Record<string, Prisma.Decimal | null>;
    expect(data.accountAmount?.toFixed()).toBe("100");
    expect(data.destinationAmount?.toFixed()).toBe("1712.5");
    expect(data.feeAmount).toBeNull();
  });

  it("rejects an omitted destinationAmount across currencies with a 400 naming it, storing nothing", async () => {
    const tx = setup();
    findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: "MXN" });

    await expect(
      createTransaction("user-1", {
        name: "Move",
        amount: "100",
        type: "transfer",
        date: "2024-01-01",
        accountId: "acc-usd",
        transferToAccountId: "acc-mxn"
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { destinationAmount: expect.any(Array) } } }
    });
    expect(tx.transaction.create).not.toHaveBeenCalled();
  });

  it("copies amount into accountAmount for a same-currency expense", async () => {
    const tx = setup();
    findAccountCurrenciesMock.mockResolvedValue({ accountCurrency: "USD", destinationCurrency: null });

    await createTransaction("user-1", {
      name: "Coffee",
      amount: "5.25",
      type: "expense",
      date: "2024-01-01",
      accountId: "acc-usd",
      executionCurrency: "USD"
    });

    const data = tx.transaction.create.mock.calls[0]?.[0].data as Record<string, Prisma.Decimal | null>;
    expect(data.accountAmount?.toFixed()).toBe("5.25");
  });

  it("rejects over-precise fiat without rounding", async () => {
    setup();

    await expect(
      createTransaction("user-1", {
        name: "Coffee",
        amount: "5.005",
        type: "expense",
        date: "2024-01-01",
        executionCurrency: "USD"
      })
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
