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
    const send = async (method: "get" | "post" | "patch", url: string, body?: object) => {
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
  });
});
