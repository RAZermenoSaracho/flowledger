import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../utils/importedTransactionQuery.js", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("../../utils/importedTransactionQuery.js")
  >();
  return { ...actual, resolveImportedTransactionIds: vi.fn() };
});

const { resolveImportedTransactionIds } = await import(
  "../../utils/importedTransactionQuery.js"
);

const resolveImportedTransactionIdsMock = vi.mocked(resolveImportedTransactionIds);

const { getImportedTransactionsPendingCount, listImportedTransactions } = await import("../importedTransactionRead.service.js");

describe("getImportedTransactionsPendingCount", () => {
  it("counts pending imported transactions for the user", async () => {
    prismaMock.providerImportedTransaction.count.mockResolvedValue(4);

    expect(await getImportedTransactionsPendingCount("user-1")).toBe(4);
    expect(prismaMock.providerImportedTransaction.count).toHaveBeenCalledWith({
      where: { userId: "user-1", status: "pending" }
    });
  });
});

describe("listImportedTransactions", () => {
  it("returns an empty list without a hydration query when no ids match", async () => {
    resolveImportedTransactionIdsMock.mockResolvedValue({ ids: [], total: 0 });
    prismaMock.providerImportedTransaction.count.mockResolvedValue(0);

    const result = await listImportedTransactions("user-1", undefined);

    expect(result).toEqual({ importedTransactions: [], total: 0, pendingCount: 0 });
    expect(prismaMock.transaction.findMany).not.toHaveBeenCalled();
    expect(prismaMock.providerImportedTransaction.findMany).not.toHaveBeenCalled();
  });

  it("hydrates and orders imported transactions to match the resolved id order", async () => {
    resolveImportedTransactionIdsMock.mockResolvedValue({ ids: ["it-2", "it-1"], total: 2 });
    prismaMock.providerImportedTransaction.findMany.mockResolvedValue([
      { id: "it-1" },
      { id: "it-2" }
    ] as never);
    prismaMock.providerImportedTransaction.count.mockResolvedValue(1);

    const result = await listImportedTransactions("user-1", undefined);

    expect(result.importedTransactions.map((row) => row.id)).toEqual([
      "it-2",
      "it-1"
    ]);
    expect(result.total).toBe(2);
  });

  it("drops an id from the ordered list if its row can't be found", async () => {
    resolveImportedTransactionIdsMock.mockResolvedValue({ ids: ["it-1", "it-missing"], total: 2 });
    prismaMock.providerImportedTransaction.findMany.mockResolvedValue([
      { id: "it-1" }
    ] as never);
    prismaMock.providerImportedTransaction.count.mockResolvedValue(0);

    const result = await listImportedTransactions("user-1", undefined);

    expect(result.importedTransactions).toEqual([{ id: "it-1", possibleDuplicates: [] }]);
  });
});

describe("listImportedTransactions — pagination", () => {
  it("forwards pagination and reports the resolver's full total for a page", async () => {
    const pagination = { kind: "offset", page: 2, pageSize: 1 };
    resolveImportedTransactionIdsMock.mockResolvedValue({ ids: ["it-2"], total: 7 });
    prismaMock.providerImportedTransaction.findMany.mockResolvedValue([{ id: "it-2" }] as never);
    prismaMock.providerImportedTransaction.count.mockResolvedValue(3);

    const result = await listImportedTransactions(
      "user-1",
      JSON.stringify({ pagination })
    );

    expect(resolveImportedTransactionIdsMock).toHaveBeenCalledWith(
      "user-1",
      undefined,
      expect.anything(),
      pagination
    );
    expect(result).toMatchObject({ total: 7, pendingCount: 3 });
    expect(result.importedTransactions).toHaveLength(1);
  });
});

describe("listImportedTransactions — possibleDuplicates", () => {
  const DAY = 86_400_000;
  const base = new Date("2026-03-10T12:00:00Z");
  const pendingRow = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    status: "pending",
    amount: -250,
    transactionDate: base,
    providerAccount: { accountId: "acc-1" },
    ...over
  });
  const txn = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    name: `Txn ${id}`,
    date: base,
    accountId: "acc-1",
    transferToAccountId: null,
    accountAmount: 250,
    destinationAmount: null,
    ...over
  });

  function setup(rows: unknown[], candidates: unknown[]) {
    resolveImportedTransactionIdsMock.mockResolvedValue({
      ids: (rows as { id: string }[]).map((r) => r.id),
      total: rows.length
    });
    prismaMock.providerImportedTransaction.findMany.mockResolvedValue(rows as never);
    prismaMock.providerImportedTransaction.count.mockResolvedValue(rows.length);
    prismaMock.transaction.findMany.mockResolvedValue(candidates as never);
  }

  it("matches by account, absolute amount and date, and issues the unlinked-only query once", async () => {
    setup([pendingRow("it-1"), pendingRow("it-2", { amount: -999 })], [txn("t-1")]);

    const { importedTransactions } = await listImportedTransactions("user-1", undefined);

    expect(importedTransactions[0]!.possibleDuplicates).toEqual([
      { id: "t-1", name: "Txn t-1", date: base.toISOString(), amount: "250" }
    ]);
    expect(importedTransactions[1]!.possibleDuplicates).toEqual([]);
    expect(prismaMock.transaction.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.transaction.findMany.mock.calls[0]![0]).toMatchObject({
      where: { userId: "user-1", providerImportedTransaction: null }
    });
  });

  it("includes exactly +/-5 days and excludes beyond", async () => {
    setup(
      [pendingRow("it-1")],
      [
        txn("in-early", { date: new Date(base.getTime() - 5 * DAY) }),
        txn("in-late", { date: new Date(base.getTime() + 5 * DAY) }),
        txn("out", { date: new Date(base.getTime() + 5 * DAY + 1000) })
      ]
    );

    const { importedTransactions } = await listImportedTransactions("user-1", undefined);

    expect(importedTransactions[0]!.possibleDuplicates.map((d) => d.id).sort()).toEqual([
      "in-early",
      "in-late"
    ]);
  });

  it("uses destinationAmount for the destination side of a transfer and caps at 3", async () => {
    setup(
      [pendingRow("it-1")],
      [
        txn("dest", { accountId: "other", transferToAccountId: "acc-1", accountAmount: 1, destinationAmount: 250 }),
        txn("wrong-side", { accountId: "other", transferToAccountId: "acc-1", accountAmount: 250, destinationAmount: 1 }),
        txn("a"),
        txn("b"),
        txn("c")
      ]
    );

    const { importedTransactions } = await listImportedTransactions("user-1", undefined);
    const ids = importedTransactions[0]!.possibleDuplicates.map((d) => d.id);

    expect(ids).toHaveLength(3);
    expect(ids).not.toContain("wrong-side");
  });

  it("gives non-pending rows an empty list and skips the query when nothing is pending", async () => {
    setup([pendingRow("it-1", { status: "ignored" })], [txn("t-1")]);

    const { importedTransactions } = await listImportedTransactions("user-1", undefined);

    expect(importedTransactions[0]!.possibleDuplicates).toEqual([]);
    expect(prismaMock.transaction.findMany).not.toHaveBeenCalled();
  });
});
