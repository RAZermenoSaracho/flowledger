import { beforeEach, describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

/**
 * `transaction.groupBy` is Prisma's most heavily overloaded generic method —
 * `vitest-mock-extended`'s typing can't express `.mockResolvedValue(...)` on
 * it directly, so this narrows it to a plain mock-like shape for test use.
 */
interface GroupByMock {
  mockResolvedValue: (value: unknown) => GroupByMock;
  mockResolvedValueOnce: (value: unknown) => GroupByMock;
}

const groupByMock = prismaMock.transaction.groupBy as unknown as GroupByMock;

const { getTransactionById, getTransactionsSummary, listTransactions } = await import("../read.service.js");

describe("getTransactionById", () => {
  it("throws a 404 when not owned by the user", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue(null);

    await expect(getTransactionById("user-1", "txn-1")).rejects.toThrow(
      "Transaction not found"
    );
  });

  it("includes only the provider transactionDate of the linked import", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "txn-1" } as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([]);

    await getTransactionById("user-1", "txn-1");

    const call = prismaMock.transaction.findFirst.mock.calls[0]?.[0] as {
      include: Record<string, unknown>;
    };
    expect(call.include.providerImportedTransaction).toEqual({
      select: { transactionDate: true }
    });
  });

  it("returns the transaction with its relations", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "txn-1" } as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([]);

    expect(await getTransactionById("user-1", "txn-1")).toMatchObject({
      id: "txn-1"
    });
  });
});

describe("getTransactionById related transactions", () => {
  const tx = (id: string, userId: string) => ({
    id, userId, name: `T ${id}`, amount: 10, executionCurrency: "USD", type: "expense", date: new Date("2026-01-01")
  });
  const expenseOf = (ownerTx: ReturnType<typeof tx>) => ({
    transactionId: ownerTx.id,
    ownerUserId: "a",
    title: "Dinner",
    totalAmount: 30,
    transaction: ownerTx,
    owner: { id: "a", username: "alice", nickname: null, name: "Alice", identityVisibility: "username_only" }
  });
  const user = (id: string, username: string) => ({ id, username, nickname: null, name: username, identityVisibility: "username_only" });
  const request = (over: Record<string, unknown>) => ({
    id: "req-1",
    status: "approved",
    amount: 30,
    createdAt: new Date("2026-01-02"),
    approvedAt: new Date("2026-01-03"),
    sharedExpenseParticipantId: "part-1",
    debtorUserId: "b",
    creditorUserId: "a",
    debtor: user("b", "bob"),
    creditor: user("a", "alice"),
    debtorTransaction: tx("deb-b", "b"),
    creditorTransaction: tx("cred-a", "a"),
    debtorTransactionId: "deb-b",
    creditorTransactionId: "cred-a",
    linkedTransactionDeletedAt: null,
    ...over
  });

  it("never loads TransactionRelation rows and scopes the settlement query to the caller", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "o" } as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([]);

    const result = await getTransactionById("a", "o");

    const include = (prismaMock.transaction.findFirst.mock.calls[0]?.[0] as { include: object }).include;
    expect(include).not.toHaveProperty("relations");
    expect(include).not.toHaveProperty("relatedBy");
    expect(JSON.stringify(prismaMock.settlementRequest.findMany.mock.calls[0]?.[0])).toContain('"ownerUserId":"a"');
    expect(result).toMatchObject({ relatedTransactions: [], relatedSettlements: [], settlementOrigin: null });
  });

  it("lists every request of an original, pending ones included, with the counterparty and only the viewer's own transaction", async () => {
    const original = tx("o", "a");
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "o" } as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([
      request({ sharedExpenseParticipant: { sharedExpense: expenseOf(original) } }),
      request({
        id: "req-2",
        status: "pending",
        approvedAt: null,
        creditorTransaction: null,
        debtorTransaction: null,
        debtorUserId: "c",
        debtor: user("c", "carol"),
        sharedExpenseParticipantId: "part-2",
        sharedExpenseParticipant: { sharedExpense: expenseOf(original) }
      })
    ] as never);

    const result = await getTransactionById("a", "o");

    expect(result.relatedTransactions).toEqual([]);
    expect(result.settlementOrigin).toBeNull();
    expect(result.relatedSettlements).toEqual([
      expect.objectContaining({
        id: "req-1",
        status: "approved",
        amount: "30",
        participantId: "part-1",
        counterparty: { id: "b", username: "bob", nickname: null, displayName: null },
        transaction: { id: "cred-a", description: "T cred-a", date: new Date("2026-01-01"), type: "expense" }
      }),
      expect.objectContaining({
        id: "req-2",
        status: "pending",
        approvedAt: null,
        counterparty: { id: "c", username: "carol", nickname: null, displayName: null },
        transaction: null
      })
    ]);
    expect(JSON.stringify(result.relatedSettlements)).not.toContain("deb-b");
  });

  it("flags the settlement side whose transaction was deleted and never a direct settlement", async () => {
    const original = tx("o", "a");
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "o" } as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([
      request({
        debtorTransaction: null,
        debtorTransactionId: null,
        linkedTransactionDeletedAt: new Date("2026-02-01"),
        sharedExpenseParticipant: { sharedExpense: expenseOf(original) }
      }),
      request({
        id: "req-direct",
        debtorTransaction: null,
        creditorTransaction: null,
        debtorTransactionId: null,
        creditorTransactionId: null,
        sharedExpenseParticipant: { sharedExpense: expenseOf(original) }
      })
    ] as never);

    const result = await getTransactionById("a", "o");

    expect(result.relatedSettlements.map((row) => [row.id, row.debtorTransactionDeleted, row.creditorTransactionDeleted])).toEqual([
      ["req-1", true, false],
      ["req-direct", false, false]
    ]);
  });

  it("lists the original as a navigable origin row and no settlements when the viewer owns it", async () => {
    const original = tx("o", "a");
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "cred-a" } as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([
      request({ sharedExpenseParticipant: { sharedExpense: expenseOf(original) } })
    ] as never);

    const result = await getTransactionById("a", "cred-a");

    expect(result.relatedTransactions.map((row) => [row.id, row.relation])).toEqual([["o", "origin"]]);
    expect(result.relatedSettlements).toEqual([]);
  });

  it("gives a participant only a non-navigable origin summary without ids or owner-private data", async () => {
    const original = { ...tx("o", "a"), accountId: "acc-secret", notes: "secret" };
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "deb-b" } as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([
      request({ sharedExpenseParticipant: { sharedExpense: expenseOf(original) } })
    ] as never);

    const result = await getTransactionById("b", "deb-b");

    expect(result.relatedTransactions).toEqual([]);
    expect(result.relatedSettlements).toEqual([]);
    expect(result.settlementOrigin).toEqual({
      title: "Dinner",
      amount: "30",
      currency: "USD",
      date: original.date,
      type: "expense",
      owner: { id: "a", username: "alice", nickname: null, displayName: null },
      originTransactionDeleted: false
    });
    const json = JSON.stringify(result);
    expect(json).not.toContain("cred-a");
    expect(json).not.toContain("acc-secret");
    expect(json).not.toContain('"o"');
  });
});

describe("getTransactionById settlements of a detached shared expense", () => {
  const user = (id: string, username: string) => ({ id, username, nickname: null, name: username, identityVisibility: "username_only" });
  const detached = {
    transactionId: null,
    transaction: null,
    ownerUserId: "a",
    title: "Dinner",
    totalAmount: 30,
    createdAt: new Date("2026-01-01"),
    originType: "expense",
    originCurrency: "MXN",
    originGroupId: null,
    originCategoryId: null,
    owner: user("a", "alice")
  };
  const settlement = {
    id: "req-1",
    status: "approved",
    amount: 30,
    createdAt: new Date("2026-01-02"),
    approvedAt: new Date("2026-01-03"),
    sharedExpenseParticipantId: "part-1",
    debtorUserId: "b",
    creditorUserId: "a",
    debtor: user("b", "bob"),
    creditor: user("a", "alice"),
    debtorTransaction: { id: "deb-b", userId: "b", name: "S", amount: 30, executionCurrency: "MXN", type: "expense", date: new Date("2026-01-03") },
    creditorTransaction: null,
    sharedExpenseParticipant: { currency: "MXN", sharedExpense: detached }
  };

  it("summarizes the snapshot for the participant and flags the deleted original", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "deb-b" } as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([settlement] as never);

    const result = await getTransactionById("b", "deb-b");

    expect(result.settlementOrigin).toEqual({
      title: "Dinner",
      amount: "30",
      currency: "MXN",
      date: detached.createdAt,
      type: "expense",
      owner: { id: "a", username: "alice", nickname: null, displayName: null },
      originTransactionDeleted: true
    });
  });

  it("gives the owner no origin row or summary once the original is gone", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "cred-a" } as never);
    prismaMock.settlementRequest.findMany.mockResolvedValue([
      { ...settlement, creditorTransaction: { ...settlement.debtorTransaction, id: "cred-a", userId: "a" } }
    ] as never);

    const result = await getTransactionById("a", "cred-a");

    expect(result.relatedTransactions).toEqual([]);
    expect(result.settlementOrigin).toBeNull();
  });
});

describe("getTransactionById participants", () => {
  beforeEach(() => {
    prismaMock.settlementRequest.findMany.mockResolvedValue([]);
  });

  it("loads only public user columns and returns the live label instead of a stored real name", async () => {
    prismaMock.transaction.findFirst.mockResolvedValue({
      id: "txn-1",
      sharedExpense: {
        participants: [
          {
            participantName: "Real Name",
            user: { id: "u2", username: "friend", name: "Real Name", identityVisibility: "username_only" }
          }
        ]
      }
    } as never);

    const result = await getTransactionById("user-1", "txn-1");

    const call = prismaMock.transaction.findFirst.mock.calls[0]?.[0] as {
      include: { sharedExpense: { include: { participants: { include: { user: { select: object } } } } } };
    };
    expect(call.include.sharedExpense.include.participants.include.user.select).toEqual({
      id: true,
      username: true,
      nickname: true,
      name: true,
      identityVisibility: true
    });
    expect(result.sharedExpense?.participants[0]?.participantName).toBe("@friend");
    expect(JSON.stringify(result)).not.toContain("Real Name");
  });
});

describe("listTransactions — query param handling", () => {
  it("scopes to the user with no query param", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(0);

    await listTransactions("user-1", undefined);

    const call = prismaMock.transaction.findMany.mock.calls[0]?.[0] as {
      where: unknown;
    };
    expect(JSON.stringify(call.where)).toContain("user-1");
  });

  it.each(["asc", "desc"] as const)("puts records without a value last when sorting by value %s", async (direction) => {
    const row = (id: string, value: number | null) => ({ id, amount: value ?? 9, executionCurrency: "USD", amountInPreferredCurrency: value, valueCurrency: value === null ? null : "USD" });
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "USD" } as never);
    prismaMock.transaction.findMany.mockResolvedValue([row("none", null), row("low", 1), row("high", 2)] as never);
    prismaMock.transaction.count.mockResolvedValue(3);

    const result = await listTransactions("user-1", JSON.stringify({ sort: [{ field: "amountInPreferredCurrency", direction }] }));

    expect(result.data.map((entry) => (entry as { id: string }).id)).toEqual(
      direction === "asc" ? ["low", "high", "none"] : ["high", "low", "none"]
    );
  });

  it("includes only the provider transactionDate of each linked import", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(0);

    await listTransactions("user-1", undefined);

    const call = prismaMock.transaction.findMany.mock.calls[0]?.[0] as {
      include: Record<string, unknown>;
    };
    expect(call.include.providerImportedTransaction).toEqual({
      select: { transactionDate: true }
    });
  });

  it("leaves the group currency out of each row", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([{ id: "t", group: { id: "g", name: "Trip", currency: "MXN" } }] as never);
    prismaMock.transaction.count.mockResolvedValue(1);

    const result = await listTransactions("user-1", undefined);

    expect(result.data[0]).toMatchObject({ group: { id: "g", name: "Trip" } });
    expect(result.data[0]!.group).not.toHaveProperty("currency");
  });

  it("rejects invalid JSON", async () => {
    await expect(listTransactions("user-1", "not json")).rejects.toThrow(
      "Invalid transactions query: not valid JSON"
    );
  });
});

describe("listTransactions — truncation at the page-size cap", () => {
  const paginationOf = (n: number) =>
    JSON.stringify({ pagination: { kind: "offset", page: 1, pageSize: n } });

  it("is not truncated when exactly the cap matches", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(10_000);

    const result = await listTransactions("user-1", undefined);

    expect(result.meta.truncated).toBe(false);
  });

  it("is truncated when one more than the cap matches", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(10_001);

    const result = await listTransactions("user-1", undefined);

    expect(result.meta.truncated).toBe(true);
  });

  it("is not truncated when the caller paginates explicitly", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(10_001);

    const result = await listTransactions("user-1", paginationOf(50));

    expect(result.meta.truncated).toBe(false);
  });
});

describe("getTransactionsSummary", () => {
  beforeEach(() => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "MXN" } as never);
  });

  it("computes income/expenses/balance from the grouped aggregation", async () => {
    groupByMock.mockResolvedValue([
      { type: "income", valueCurrency: "MXN", total: "1000" },
      { type: "expense", valueCurrency: "MXN", total: "400" }
    ] as never);

    const result = await getTransactionsSummary("user-1", undefined);

    expect(result).toMatchObject({ income: 1000, expenses: 400, balance: 600 });
  });

  it("defaults missing income/expense buckets to 0", async () => {
    groupByMock.mockResolvedValue([] as never);

    expect(await getTransactionsSummary("user-1", undefined)).toEqual({
      currency: "MXN",
      income: 0,
      expenses: 0,
      balance: 0,
      byCurrency: [],
      estimated: false,
      partial: false,
      excluded: [],
      disclosures: []
    });
  });

  it("says which currencies have records with no value, which the totals leave out", async () => {
    (groupByMock as unknown as { mockImplementation: (fn: (args: unknown) => Promise<unknown>) => void }).mockImplementation((args) =>
      Promise.resolve(
        /"amountInPreferredCurrency":(null|\{"equals":null)/.test(JSON.stringify(args))
          ? [{ type: "expense", executionCurrency: "XMR", original: "2" }, { type: "expense", executionCurrency: "DAI", original: "3" }]
          : [{ type: "expense", valueCurrency: "MXN", executionCurrency: "MXN", total: "400", original: "400" }]
      ));

    expect(await getTransactionsSummary("user-1", undefined)).toMatchObject({
      expenses: 400,
      byCurrency: [
        { currency: "DAI", income: 0, expenses: 3 },
        { currency: "MXN", income: 0, expenses: 400 },
        { currency: "XMR", income: 0, expenses: 2 }
      ],
      partial: true,
      excluded: ["DAI", "XMR"],
      disclosures: ["rates_missing"]
    });
  });
});

describe("getTransactionsSummary — credit-card income", () => {
  beforeEach(() => {
    prismaMock.user.findUniqueOrThrow.mockResolvedValue({ preferredCurrency: "MXN" } as never);
  });

  it("runs the income bucket with a card-account exclusion that keeps unlinked income", async () => {
    groupByMock.mockResolvedValue([{ type: "income", valueCurrency: "MXN", total: "8000" }] as never);

    await getTransactionsSummary("user-1", undefined);

    const calls = (prismaMock.transaction.groupBy as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    const serialized = calls.map((call) => JSON.stringify(call[0]));
    expect(serialized.some((json) => json.includes("credit_card"))).toBe(true);
    expect(serialized.some((json) => !json.includes("credit_card"))).toBe(true);
  });
});
