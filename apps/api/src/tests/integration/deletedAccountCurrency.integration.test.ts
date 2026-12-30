import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

let app: Express;
let prisma: typeof import("../../db/prisma.js").prisma;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function session() {
  const auth = await createAuthedUser(app);
  const headers = { Authorization: `Bearer ${auth.token}` };
  const send = async (method: "get" | "post" | "put" | "patch" | "delete", url: string, body?: object) => {
    const res = await request(app)[method](url).set(headers).send(body);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body as Json;
  };
  await send("patch", "/users/me", { name: "Test", email: auth.user.email, preferredCurrency: "MXN" });
  const account = async (name: string, type: string) =>
    (await send("post", "/accounts", { name, type, currency: "MXN", ...(type === "credit_card" ? { creditLimit: "50000" } : {}) })).account.id as string;
  const figures = async () => {
    const { summary } = await send("get", "/reports/summary");
    return { expenses: summary.totalExpenses, income: summary.totalIncome, cardCredits: summary.creditCardCredits.total };
  };
  const add = (body: object) => send("post", "/transactions", { date: new Date().toISOString(), ...body });
  return { send, account, figures, add };
}
const usd = { amount: "100", executionCurrency: "USD", accountAmount: "1700" };

describe("deleting an account keeps past report figures", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
  }, 180_000);
  afterAll(stopTestDatabase);

  it.each(["credit_card", "checking"])("foreign expense on a %s", async (type) => {
    const { send, account, figures, add } = await session();
    const id = await account("A", type);
    await add({ type: "expense", name: "Hotel", accountId: id, ...usd });
    const before = await figures();
    await send("delete", `/accounts/${id}?confirm=true`);
    expect(await figures()).toEqual(before);
  });

  it("foreign income on a checking account", async () => {
    const { send, account, figures, add } = await session();
    const id = await account("A", "checking");
    await add({ type: "income", name: "Pay", accountId: id, ...usd });
    const before = await figures();
    await send("delete", `/accounts/${id}?confirm=true`);
    expect(await figures()).toEqual(before);
  });

  it.each(["source", "destination"])("foreign transfer into a card, deleting the %s account", async (leg) => {
    const { send, account, figures, add } = await session();
    const from = await account("From", "checking");
    const card = await account("Card", "credit_card");
    await add({ type: "transfer", name: "Pay", accountId: from, transferToAccountId: card, ...usd, destinationAmount: "1705" });
    const before = await figures();
    await send("delete", `/accounts/${leg === "source" ? from : card}?confirm=true`);
    expect(await figures()).toEqual(before);
  });

  it("card payment income on a deleted card stays a card credit", async () => {
    const { send, account, figures, add } = await session();
    const card = await account("Card", "credit_card");
    await add({ type: "income", name: "Payment", accountId: card, creditCardKind: "payment", ...usd });
    const before = await figures();
    await send("delete", `/accounts/${card}?confirm=true`);
    expect(await figures()).toEqual(before);
  });

  it("renaming a row of a deleted account keeps its applied amount", async () => {
    const { send, account, figures, add } = await session();
    const id = await account("A", "checking");
    const expense = await add({ type: "expense", name: "Hotel", accountId: id, ...usd });
    const before = await figures();
    await send("delete", `/accounts/${id}?confirm=true`);
    await send("put", `/transactions/${expense.transaction.id}`, { name: "Hotel 2", amount: "100", accountId: null });
    expect(await figures()).toEqual(before);
  });

  it("discloses an account deleted before its currency was kept", async () => {
    const { send, account, add } = await session();
    const id = await account("A", "checking");
    const expense = await add({ type: "expense", name: "Hotel", accountId: id, ...usd });
    expect((await send("get", "/reports/summary")).disclosures).not.toContain("deleted_account_currency_unknown");
    await send("delete", `/accounts/${id}?confirm=true`);
    await prisma.transaction.update({ where: { id: expense.transaction.id }, data: { deletedAccountCurrency: null } });
    for (const report of ["summary", "by-category", "monthly-cashflow"]) {
      expect((await send("get", `/reports/${report}`)).disclosures).toContain("deleted_account_currency_unknown");
    }
  });
});
