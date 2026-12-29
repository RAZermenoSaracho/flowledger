import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see docs/development/testing.md).
let app: Express;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("foreign-currency card entries in reports (real Postgres)", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
  }, 180_000);
  afterAll(stopTestDatabase);

  it("counts the amount charged to the account, not today's rate", async () => {
    const auth = await createAuthedUser(app);
    const headers = { Authorization: `Bearer ${auth.token}` };
    const send = async (method: "get" | "post" | "patch" | "put", url: string, body?: object) => {
      const res = await request(app)[method](url).set(headers).send(body);
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      return res.body as Json;
    };
    await send("patch", "/users/me", { name: "Test", email: auth.user.email, preferredCurrency: "MXN" });
    const account = async (body: object) => (await send("post", "/accounts", { currency: "MXN", ...body })).account.id as string;
    const checking = await account({ name: "Checking", type: "checking" });
    const card = await account({ name: "Card", type: "credit_card", creditLimit: "50000" });
    const group = (await send("post", "/groups", { name: "Trip" })).group.id as string;
    const date = new Date().toISOString();
    await send("post", "/transactions", { type: "expense", name: "Hotel", date, amount: "100", executionCurrency: "USD", accountAmount: "1700", accountId: card, groupId: group });
    await send("post", "/transactions", { type: "transfer", name: "Pay", date, amount: "100", executionCurrency: "USD", accountAmount: "1710", destinationAmount: "1705", accountId: checking, transferToAccountId: card });

    const { summary } = await send("get", "/reports/summary");
    expect(summary.totalExpenses).toBe(1700);
    expect(summary.creditCardCredits).toMatchObject({ transfers: "1705" });
    const byCategory = await send("get", "/reports/by-category");
    expect(byCategory.expenseCategories.map((row: Json) => row.total)).toEqual([1700]);
    expect((await send("get", "/reports/monthly-cashflow")).cashflow.at(-1).netExpenses).toBe(1700);
    expect((await send("get", `/groups/${group}`)).group.summary.totalExpenses).toBe(1700);

    // A budget counts the same amount, and a refund of it does too.
    const food = (await send("post", "/categories", { name: "Food", type: "expense" })).category.id as string;
    await send("put", `/categories/${food}`, { monthlyBudget: "5000" });
    await send("post", "/transactions", { type: "expense", name: "Dinner", date, amount: "30", executionCurrency: "USD", accountAmount: "500", accountId: card, categoryId: food });
    await send("post", "/transactions", { type: "income", name: "Back", date, amount: "10", executionCurrency: "USD", accountAmount: "170", accountId: card, creditCardKind: "refund", expenseOffsetCategoryId: food });
    const budget = (await send("get", "/categories/budgets")).budgets[0];
    expect(budget.spent).toBe("330");
    const after = (await send("get", "/reports/summary")).summary;
    expect(after).toMatchObject({ totalGrossExpenses: 2200, totalExpenseReimbursements: 170 });
    expect(after.creditCardCredits).toMatchObject({ refunds: "170" });

    // Savings rate of the previous month.
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)).toISOString();
    await send("post", "/transactions", { type: "income", name: "Salary", date: lastMonth, amount: "3400", accountId: checking });
    await send("post", "/transactions", { type: "expense", name: "Flight", date: lastMonth, amount: "100", executionCurrency: "USD", accountAmount: "1700", accountId: card });
    expect((await send("get", "/reports/financial-overview")).savingsRate).toMatchObject({ status: "ok", netExpenses: 1700, rate: 50 });

    // A row without an applied amount is converted at today's rate (2 in the test stub), never dropped.
    const { prisma } = await import("../../db/prisma.js");
    await prisma.transaction.updateMany({ where: { name: "Hotel", userId: auth.user.id }, data: { accountAmount: null } });
    expect((await send("get", "/reports/summary")).summary.totalGrossExpenses).toBe(2400);
  });
});
