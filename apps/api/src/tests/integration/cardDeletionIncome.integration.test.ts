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
    savings: overview.savingsRate,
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
    const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 15)).toISOString();
    await income({ name: "Old salary", amount: "1000", accountId: checking, date: lastMonth });
    await income({ name: "Old credit", amount: "500", accountId: card, date: lastMonth });
    await send("post", "/transactions", { type: "expense", name: "Rent", date: lastMonth, amount: "250", accountId: checking });
    const food = (await send("post", "/categories", { name: "Food", type: "expense" })).category.id as string;
    await income({ name: "Refund", amount: "20", accountId: card, creditCardKind: "refund", expenseOffsetCategoryId: food });
    // A card row that a settlement recorded: a pending reversal relies on its `updatedAt`.
    const settled = await income({ name: "Settled", amount: "15", accountId: card });
    const { prisma } = await import("../../db/prisma.js");
    const { userId } = settled;
    const shared = await prisma.sharedExpense.create({
      data: { ownerUserId: userId, title: "Dinner", totalAmount: "15", participants: { create: { participantName: "Friend", shareAmount: "15" } } },
      include: { participants: true }
    });
    await prisma.settlementRequest.create({
      data: { sharedExpenseParticipantId: shared.participants[0]!.id, debtorUserId: userId, creditorUserId: userId, amount: "15", status: "approved", creditorTransactionId: settled.id }
    });
    const settledRow = () => prisma.transaction.findUniqueOrThrow({ where: { id: settled.id }, select: { updatedAt: true, fromDeletedCard: true } });
    const { updatedAt } = await settledRow();

    const before = await figures(send, checking);
    expect(before.summary).toBe(2000);
    expect(before.savings).toMatchObject({ status: "ok", rate: 75 });
    const netExpenses = async () => (await send("get", "/reports/summary")).summary.totalNetExpenses;
    const expensesBefore = await netExpenses();

    await send("delete", `/accounts/${card}?confirm=true`);
    expect(await figures(send, checking)).toEqual(before);
    expect(await netExpenses()).toBe(expensesBefore);
    const unlinked = (await send("get", `/transactions/${plain.id}`)).transaction;
    expect(unlinked).toMatchObject({ fromDeletedCard: true });
    expect(await settledRow()).toEqual({ updatedAt, fromDeletedCard: true });

    // The web sends an explicit null kind for a row with no card.
    const { transaction } = await send("put", `/transactions/${plain.id}`, { name: "Renamed", creditCardKind: null });
    expect(transaction.fromDeletedCard).toBe(true);
    expect(await figures(send, checking)).toEqual(before);

    // Given an account, it follows that account, also after that account is deleted.
    const savings = await account({ name: "Savings", type: "savings" });
    await send("put", `/transactions/${plain.id}`, { accountId: savings });
    expect((await figures(send, checking)).summary).toBe(2070);
    await send("delete", `/accounts/${savings}?confirm=true`);
    expect((await figures(send, checking)).summary).toBe(2070);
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
