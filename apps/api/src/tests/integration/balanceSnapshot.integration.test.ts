import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const READ_AT = new Date("2026-03-10T12:00:00Z");

async function session() {
  const { token, user } = await createAuthedUser(app);
  const send = async (method: "get" | "post" | "patch" | "put" | "delete", url: string, body?: object) => {
    const res = await request(app)[method](url).set({ Authorization: `Bearer ${token}` }).send(body);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body as Json;
  };
  const category = (await send("post", "/categories", { name: "Food", type: "expense" })).category.id as string;
  const link = (suffix: string, balance: number | undefined, readAt: Date | null = READ_AT) =>
    prisma.providerAccount.create({
      data: {
        userId: user.id,
        provider: "test",
        providerCredentialId: `${user.id}-cred`,
        providerAccountId: suffix,
        accountMetadata: { name: "Bank", type: "checking", currency: "USD", ...(balance === undefined ? {} : { balance }) },
        lastSyncSuccessAt: readAt
      }
    });
  const confirm = (providerAccountId: string, extra: object = {}) =>
    send("post", "/providers/accounts/confirm", { accounts: [{ providerAccountId, ...extra }] });
  const importRow = async (providerAccountId: string, ref: string, amount: number, date: string) => {
    const row = await prisma.providerImportedTransaction.create({
      data: {
        userId: user.id,
        providerAccountRefId: providerAccountId,
        provider: "test",
        providerCredentialId: `${user.id}-cred`,
        providerAccountId: "acc",
        providerTransactionId: `${user.id}-${ref}`,
        description: ref,
        amount,
        currency: "USD",
        transactionDate: new Date(date),
        categoryId: amount < 0 ? category : null,
        rawData: {}
      }
    });
    return send("post", `/transactions/imported/${row.id}/import`, {});
  };
  const account = async (id: string) =>
    (await send("get", "/accounts")).accounts.find((row: Json) => row.id === id) as Json;
  const manual = async (initialBalance: string) =>
    (await send("post", "/accounts", { name: "Mine", type: "checking", currency: "USD", initialBalance })).account.id as string;
  const raw = (method: "post" | "put" | "delete", url: string, body?: object) =>
    request(app)[method](url).set({ Authorization: `Bearer ${token}` }).send(body);
  const changes = async (id: string) =>
    ((await account(id)).openingBalance.changes as Json[]).map((change) => [change.reason, change.before, change.after]);
  return { send, raw, changes, link, confirm, importRow, account, manual, category };
}

describe("bank balance snapshot", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
  }, 180_000);
  afterAll(async () => {
    await prisma?.$disconnect();
    await stopTestDatabase();
  }, 60_000);

  it("leaves the bank balance unchanged when history is imported, and shows the opening balance it implies", async () => {
    const { link, confirm, importRow, account, changes } = await session();
    const bank = await link("a", 1000);
    const id = (await confirm(bank.id)).accounts[0].linkedAccountId as string;

    await importRow(bank.id, "old", -50, "2026-03-01T00:00:00Z");
    await importRow(bank.id, "old-2", -30, "2026-03-02T00:00:00Z");
    const after = await account(id);
    expect(after.currentBalance).toBe("1000");
    expect(after.initialBalance).toBe("1080");
    expect(after.openingBalance).toMatchObject({ balanceAsOf: READ_AT.toISOString(), historyMayBeCountedTwice: false });
    expect(await changes(id)).toEqual([
      ["historical_import", "1000", "1050"],
      ["historical_import", "1050", "1080"]
    ]);

    await importRow(bank.id, "new", -10, "2026-03-11T00:00:00Z");
    expect((await account(id)).currentBalance).toBe("990");
  });

  it("changes an existing account's balance only when confirmed, and records it", async () => {
    const { send, link, confirm, importRow, account, manual, category } = await session();
    const kept = await manual("200");
    const keptLink = await link("kept", 700);
    await confirm(keptLink.id, { accountId: kept });
    await importRow(keptLink.id, "k-old", -50, "2026-03-01T00:00:00Z");
    expect((await account(kept)).currentBalance).toBe("200");

    const replaced = await manual("200");
    await send("post", "/transactions", {
      type: "expense", name: "Cash", amount: "20", executionCurrency: "USD", accountId: replaced,
      categoryId: category, date: "2026-03-05T00:00:00Z"
    });
    const bank = await link("replaced", 700);
    await confirm(bank.id, { accountId: replaced, replaceBalanceOfAccountId: replaced });
    await importRow(bank.id, "r-old", -50, "2026-03-01T00:00:00Z");
    const after = await account(replaced);
    expect(after.currentBalance).toBe("700");
    expect(after.openingBalance.changes[0]).toMatchObject({ reason: "bank_link", before: "200", after: "720" });

    await send("put", `/accounts/${replaced}`, { initialBalance: "780" });
    const edited = await account(replaced);
    expect(edited.currentBalance).toBe("710");
    expect(edited.openingBalance.changes.at(-1)).toMatchObject({ reason: "manual_edit" });
  });

  it("invents no timestamp: without a dated balance, imports behave as before", async () => {
    const { link, confirm, importRow, account } = await session();
    const bank = await link("undated", 500, null);
    const id = (await confirm(bank.id)).accounts[0].linkedAccountId as string;
    await importRow(bank.id, "old", -50, "2026-03-01T00:00:00Z");
    const after = await account(id);
    expect(after.currentBalance).toBe("450");
    expect(after.openingBalance).toEqual({ balanceAsOf: null, historyMayBeCountedTwice: true, changes: [] });
  });

  it.each(["checking", "card"])("converting an imported %s row into a card payment moves neither fetched balance", async (side) => {
    const { send, link, confirm, importRow, account } = await session();
    const checkingLink = await link("checking", 1000);
    const cardLink = await prisma.providerAccount.update({
      where: { id: (await link("card", -1000)).id },
      data: { accountMetadata: { name: "Card", type: "credit_card", currency: "USD", balance: -1000 } }
    });
    const checking = (await confirm(checkingLink.id)).accounts[0].linkedAccountId as string;
    const card = (await confirm(cardLink.id)).accounts[0].linkedAccountId as string;

    const [linkId, amount] = side === "checking" ? [checkingLink.id, -200] : [cardLink.id, 200];
    const imported = await importRow(linkId, "pay", amount, "2026-03-01T00:00:00Z");
    await send("put", `/transactions/${imported.importedTransaction.transactionId}`, {
      type: "transfer", accountId: checking, transferToAccountId: card, categoryId: null
    });

    expect((await account(checking)).currentBalance).toBe("1000");
    expect((await account(card)).currentBalance).toBe("-1000");
  });

  it("records the opening balance when an imported transaction is edited or deleted", async () => {
    const { send, link, confirm, importRow, account, changes } = await session();
    const bank = await link("a", 1000);
    const id = (await confirm(bank.id)).accounts[0].linkedAccountId as string;
    const { importedTransaction } = await importRow(bank.id, "old", -50, "2026-03-01T00:00:00Z");
    const url = `/transactions/${importedTransaction.transactionId}`;

    await send("put", url, { amount: "60", accountId: id });
    await send("delete", url);

    expect((await account(id)).currentBalance).toBe("1000");
    expect(await changes(id)).toEqual([
      ["historical_import", "1000", "1050"],
      ["transaction_edit", "1050", "1060"],
      ["transaction_delete", "1060", "1000"]
    ]);
  });

  it("does not relink or replace a second target from a read taken before the first confirmation", async () => {
    const { raw, link, confirm, manual, account } = await session();
    const bank = await link("a", 700);
    const [first, second] = [await manual("100"), await manual("200")];
    const stale = await prisma.providerAccount.findFirst({ where: { id: bank.id }, include: { account: true, connection: true } });
    await confirm(bank.id, { accountId: first, replaceBalanceOfAccountId: first });

    const spy = vi.spyOn(prisma.providerAccount, "findFirst").mockResolvedValueOnce(stale as never);
    const res = await raw("post", "/providers/accounts/confirm", {
      accounts: [{ providerAccountId: bank.id, accountId: second, replaceBalanceOfAccountId: second }]
    });
    spy.mockRestore();

    expect(res.status).toBe(409);
    expect((await account(second)).currentBalance).toBe("200");
    expect((await account(first)).currentBalance).toBe("700");
  });

  it("rejects a confirmation naming another account", async () => {
    const { raw, link, manual } = await session();
    const bank = await link("a", 700);
    const res = await raw("post", "/providers/accounts/confirm", {
      accounts: [{ providerAccountId: bank.id, accountId: await manual("1"), replaceBalanceOfAccountId: await manual("2") }]
    });
    expect(res.status).toBe(400);
  });

  it("never records a stale value as the one a balance edit replaced", async () => {
    const { raw, manual, account } = await session();
    const id = await manual("200");
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    // Another edit holds the row, uncommitted, while the request reads and then waits to write.
    const other = prisma.$transaction(async (tx) => {
      await tx.account.update({ where: { id }, data: { initialBalance: "300" } });
      await pause(800);
    });
    await pause(100);
    const res = await raw("put", `/accounts/${id}`, { initialBalance: "400" });
    await other;

    const after = await account(id);
    if (res.status === 409) expect(after.initialBalance).toBe("300");
    else expect((after.openingBalance.changes as Json[]).at(-1)!.before).toBe("300");
  });

  it("judges an import racing a balance replacement against the new balance time", async () => {
    const { send, raw, link, confirm, account, category } = await session();
    const { user } = await send("get", "/auth/me");
    const old = await link("old", 1000);
    const id = (await confirm(old.id)).accounts[0].linkedAccountId as string;
    const row = await prisma.providerImportedTransaction.create({
      data: {
        userId: user.id, providerAccountRefId: old.id, provider: "test", providerCredentialId: `${user.id}-cred`,
        providerAccountId: "acc", providerTransactionId: `${user.id}-race`, description: "race", amount: -50,
        currency: "USD", transactionDate: new Date("2026-03-15T00:00:00Z"), categoryId: category, rawData: {}
      }
    });
    const notification = await prisma.notification.create({
      data: { userId: user.id, type: "provider_transactions_pending", title: "Pending", message: "Pending" }
    });
    const fresh = await link("fresh", 700, new Date("2026-03-20T00:00:00Z"));
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    // Holding the notification stops the import after it has read the balance times and before it commits.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const holder = prisma.$transaction(async (tx) => {
      await tx.notification.update({ where: { id: notification.id }, data: { title: "Held" } });
      await held;
    }, { timeout: 30_000 });
    await pause(100);
    const importing = raw("post", `/transactions/imported/${row.id}/import`, {}).then((res) => res);
    await pause(1000);
    await confirm(fresh.id, { accountId: id, replaceBalanceOfAccountId: id });
    release();
    await holder;

    expect((await importing).status).toBeLessThan(300);
    expect((await account(id)).currentBalance).toBe("700");
  });

  it("returns an undated link's opening balance when a second bank is linked before the deletion", async () => {
    const { send, link, confirm, importRow, account } = await session();
    const old = await link("old", 1000, null);
    const id = (await confirm(old.id)).accounts[0].linkedAccountId as string;
    const { importedTransaction } = await importRow(old.id, "x", -50, "2026-03-01T00:00:00Z");
    await confirm((await link("second", 950)).id, { accountId: id });

    await send("delete", `/transactions/${importedTransaction.transactionId}`);

    expect((await account(id)).currentBalance).toBe("1000");
  });

  it("removes a card payment imported before the card was linked", async () => {
    const { send, link, confirm, importRow, account, manual } = await session();
    const bank = await link("checking", 1000);
    const checking = (await confirm(bank.id)).accounts[0].linkedAccountId as string;
    const card = await manual("-1000");
    const { importedTransaction } = await importRow(bank.id, "pay", -200, "2026-03-01T00:00:00Z");
    const url = `/transactions/${importedTransaction.transactionId}`;
    await send("put", url, { type: "transfer", accountId: checking, transferToAccountId: card, categoryId: null });
    await confirm((await link("card", -800)).id, { accountId: card });

    await send("delete", url);

    expect((await account(card)).currentBalance).toBe("-1000");
  });

  it("does not let a later link's time change what was already counted", async () => {
    const { send, link, confirm, importRow, account } = await session();
    const first = await link("first", 1000);
    const id = (await confirm(first.id)).accounts[0].linkedAccountId as string;
    const { importedTransaction } = await importRow(first.id, "between", -50, "2026-03-15T00:00:00Z");
    expect((await account(id)).currentBalance).toBe("950");
    await confirm((await link("later", 950, new Date("2026-03-20T00:00:00Z"))).id, { accountId: id });

    await send("delete", `/transactions/${importedTransaction.transactionId}`);

    expect((await account(id)).currentBalance).toBe("1000");
  });

  it("replays to the stored opening balance through import, edit, delete and re-import around a second link", async () => {
    const { send, link, confirm, importRow, account, changes } = await session();
    const first = await link("first", 1000);
    const id = (await confirm(first.id)).accounts[0].linkedAccountId as string;
    const { importedTransaction } = await importRow(first.id, "a", -50, "2026-03-01T00:00:00Z");
    await confirm((await link("second", 1000, new Date("2026-03-20T00:00:00Z"))).id, { accountId: id });
    const url = `/transactions/${importedTransaction.transactionId}`;
    await send("put", url, { amount: "60", accountId: id });
    await send("delete", url);
    await importRow(first.id, "a-again", -50, "2026-03-01T00:00:00Z");

    const history = await changes(id);
    expect(history.map(([, before]) => before)).toEqual(["1000", ...history.slice(0, -1).map(([, , after]) => after)]);
    const after = await account(id);
    expect(history.at(-1)![2]).toBe(after.initialBalance);
    expect(after.currentBalance).toBe("1000");
  });

  it("keeps the first link's time when a second bank is linked without replacing, and says so", async () => {
    const { link, confirm, importRow, account } = await session();
    const first = await link("a", 1000);
    const id = (await confirm(first.id)).accounts[0].linkedAccountId as string;
    const second = await link("b", 1000, new Date("2026-03-20T00:00:00Z"));
    await confirm(second.id, { accountId: id });

    await importRow(first.id, "after-a", -50, "2026-03-15T00:00:00Z");
    await importRow(second.id, "before-a", -30, "2026-03-01T00:00:00Z");

    const after = await account(id);
    expect(after.currentBalance).toBe("950");
    expect(after.openingBalance).toMatchObject({ balanceAsOf: READ_AT.toISOString(), historyMayBeCountedTwice: true });
  });

  /** A linked bank at 1000 with one imported 100 expense it already contains. */
  async function containedExpense() {
    const owner = await session();
    const bank = await owner.link("a", 1000);
    const id = (await owner.confirm(bank.id)).accounts[0].linkedAccountId as string;
    await owner.importRow(bank.id, "old", -100, "2026-03-01T00:00:00Z");
    const txId = (await prisma.transaction.findFirstOrThrow({ where: { accountId: id } })).id;
    const corrections = async () =>
      (await prisma.transactionCorrection.findMany({ where: { transactionId: txId }, orderBy: { createdAt: "asc" } }))
        .map((row) => row.action);
    const remove = async (query: string) => {
      const url = `/transactions/${txId}?${query}`;
      const state = async () => {
        const { initialBalance, openingBalance } = await owner.account(id);
        return { initialBalance, changes: openingBalance.changes as Json[] };
      };
      const before = await state();
      const asked = await owner.raw("delete", url);
      if (asked.status !== 409) return expect(asked.status, JSON.stringify(asked.body)).toBe(204);
      expect(await state()).toEqual(before);
      const res = await owner.raw("delete", `${url}&confirm=${asked.body.confirm}`);
      expect(res.status, JSON.stringify(res.body)).toBe(204);
    };
    return { ...owner, id, txId, corrections, remove };
  }

  it.each(["", "shares=keep"])("edits and deletes a shared imported expense, adjusting the opening balance once each (%s)", async (query) => {
    const { raw, changes, account, id, txId, corrections, remove } = await containedExpense();
    const other = await session();
    const { user } = await other.send("get", "/auth/me");
    const share = (amount: string) => ({
      sharedExpense: { enabled: true, title: "Shared", participants: [{ userId: user.id, share: amount }] }
    });
    expect((await raw("put", `/transactions/${txId}`, share("40"))).status).toBe(200);
    const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: user.id } });
    await other.send("post", `/shared-expenses/${row.sharedExpenseId}/accept`);

    const edit = { amount: "30", ...share("30") };
    const asked = await raw("put", `/transactions/${txId}`, edit);
    expect(asked.body.code, JSON.stringify(asked.body)).toBe("confirmation_required");
    // The refused edit rolled back its opening-balance adjustment with it.
    expect(await changes(id)).toEqual([["historical_import", "1000", "1100"]]);
    expect((await account(id)).currentBalance).toBe("1000");

    expect((await raw("put", `/transactions/${txId}`, { ...edit, confirm: asked.body.confirm })).status).toBe(200);
    expect((await account(id)).currentBalance).toBe("1000");
    await remove(query);

    expect((await account(id)).currentBalance).toBe("1000");
    expect(await changes(id)).toEqual([
      ["historical_import", "1000", "1100"],
      ["transaction_edit", "1100", "1030"],
      ["transaction_delete", "1030", "1000"]
    ]);
    // Sharing and editing are not both financial changes: only the amount edit and the deletion are corrections.
    expect(await corrections()).toEqual(["update", "delete"]);
  });

  it("keeps the fetched balance through a settlement-marked imported payment's currency correction and deletion", async () => {
    const { raw, changes, account, id, txId, corrections, remove } = await containedExpense();
    const put = async (body: object) => {
      const res = await raw("put", `/transactions/${txId}`, body);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect((await account(id)).currentBalance).toBe("1000");
    };

    await put({ isSettlement: true });
    await put({ executionCurrency: "EUR", amount: "90", accountAmount: "100" });
    expect(await changes(id)).toHaveLength(1);
    await put({ accountAmount: "120" });
    await remove("");

    expect((await account(id)).currentBalance).toBe("1000");
    expect(await changes(id)).toEqual([
      ["historical_import", "1000", "1100"],
      ["transaction_edit", "1100", "1120"],
      ["transaction_delete", "1120", "1000"]
    ]);
    expect((await corrections()).at(-1)).toBe("delete");
  });
});
