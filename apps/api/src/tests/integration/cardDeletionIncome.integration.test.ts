import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see docs/development/testing.md).
let app: Express;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function session() {
  const auth = await createAuthedUser(app);
  const headers = { Authorization: `Bearer ${auth.token}` };
  const send = async (method: "get" | "post" | "put" | "delete", url: string, body?: object) => {
    const res = await request(app)[method](url).set(headers).send(body);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body as Json;
  };
  const account = async (body: object) => (await send("post", "/accounts", { currency: "USD", ...body })).account.id as string;
  const income = async (body: object) =>
    (await send("post", "/transactions", { type: "income", date: new Date().toISOString(), ...body })).transaction as Json;
  return { send, account, income };
}

/** The income every surface reports, plus the balance of one account. */
async function figures(send: Awaited<ReturnType<typeof session>>["send"], accountId: string) {
  const { summary } = await send("get", "/reports/summary");
  const overview = await send("get", "/reports/financial-overview");
  return {
    summary: summary.totalIncome,
    gross: summary.totalGrossIncome,
    byCategory: (await send("get", "/reports/by-category")).incomeCategories.reduce((sum: number, row: Json) => sum + row.total, 0),
    cashflow: (await send("get", "/reports/monthly-cashflow")).cashflow.reduce((sum: number, row: Json) => sum + row.netIncome, 0),
    transactions: (await send("get", "/transactions/summary")).income,
    savingsStatus: overview.savingsRate.status,
    balance: (await send("get", "/accounts")).accounts.find((row: Json) => row.id === accountId).currentBalance
  };
}

describe("income of a deleted credit card (real Postgres)", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
  }, 180_000);
  afterAll(stopTestDatabase);

  it("never becomes earned income, with or without a kind, even after an edit", async () => {
    const { send, account, income } = await session();
    const checking = await account({ name: "Checking", type: "checking" });
    const card = await account({ name: "Card", type: "credit_card", creditLimit: "5000" });
    await income({ name: "Salary", amount: "1000", accountId: checking });
    await income({ name: "Payment", amount: "300", accountId: card, creditCardKind: "payment" });
    const plain = await income({ name: "Credit", amount: "70", accountId: card });
    const before = await figures(send, checking);
    expect(before.summary).toBe(1000);

    await send("delete", `/accounts/${card}?confirm=true`);
    expect(await figures(send, checking)).toEqual(before);

    // The web sends an explicit null kind for a row with no card.
    const { transaction } = await send("put", `/transactions/${plain.id}`, { name: "Renamed", creditCardKind: null });
    expect(transaction.creditCardKind).toBe("other");
    expect(await figures(send, checking)).toEqual(before);
  });

  it("keeps income of a former card that became a checking account as income when deleted", async () => {
    const { send, account, income } = await session();
    const checking = await account({ name: "Other", type: "checking" });
    const card = await account({ name: "Was a card", type: "credit_card", creditLimit: "5000" });
    await income({ name: "Cashback", amount: "40", accountId: card, creditCardKind: "cashback" });
    await send("put", `/accounts/${card}`, { type: "checking" });
    const before = await figures(send, checking);
    expect(before.summary).toBe(40);

    await send("delete", `/accounts/${card}?confirm=true`);
    expect(await figures(send, checking)).toEqual(before);
  });
});
