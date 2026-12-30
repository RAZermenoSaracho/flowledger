import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
        categoryId: category,
        rawData: {}
      }
    });
    return send("post", `/transactions/imported/${row.id}/import`, {});
  };
  const account = async (id: string) =>
    (await send("get", "/accounts")).accounts.find((row: Json) => row.id === id) as Json;
  const manual = async (initialBalance: string) =>
    (await send("post", "/accounts", { name: "Mine", type: "checking", currency: "USD", initialBalance })).account.id as string;
  return { send, link, confirm, importRow, account, manual, category };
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
    const { link, confirm, importRow, account } = await session();
    const bank = await link("a", 1000);
    const id = (await confirm(bank.id)).accounts[0].linkedAccountId as string;

    await importRow(bank.id, "old", -50, "2026-03-01T00:00:00Z");
    await importRow(bank.id, "old-2", -30, "2026-03-02T00:00:00Z");
    const after = await account(id);
    expect(after.currentBalance).toBe("1000");
    expect(after.initialBalance).toBe("1000");
    expect(after.openingBalance).toMatchObject({ balance: "1080", balanceAsOf: READ_AT.toISOString() });
    expect(after.openingBalance.changes.map((change: Json) => [change.before, change.after])).toEqual([
      ["1000", "1050"],
      ["1050", "1080"]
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
    await confirm(bank.id, { accountId: replaced, replaceBalance: true });
    await importRow(bank.id, "r-old", -50, "2026-03-01T00:00:00Z");
    const after = await account(replaced);
    expect(after.currentBalance).toBe("700");
    expect(after.openingBalance.changes[0]).toMatchObject({ reason: "bank_link", before: "200", after: "720" });

    await send("put", `/accounts/${replaced}`, { initialBalance: "730" });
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
    expect(after.openingBalance).toBeNull();
  });
});
