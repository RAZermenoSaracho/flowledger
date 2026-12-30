import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see docs/development/testing.md).
let app: Express;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("foreign card purchase, payment and refund in a group (real Postgres)", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
  }, 180_000);
  afterAll(stopTestDatabase);

  it("gives the group and the group-filtered report the same charged, net figures", async () => {
    const auth = await createAuthedUser(app);
    const headers = { Authorization: `Bearer ${auth.token}` };
    const send = async (method: "get" | "post" | "patch", url: string, body?: object) => {
      const res = await request(app)[method](url).set(headers).send(body);
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      return res.body as Json;
    };
    await send("patch", "/users/me", { name: "Test", email: auth.user.email, preferredCurrency: "MXN" });
    const card = (await send("post", "/accounts", { name: "Card", type: "credit_card", currency: "MXN", creditLimit: "50000" })).account.id as string;
    const group = (await send("post", "/groups", { name: "Trip" })).group.id as string;
    const food = (await send("post", `/groups/${group}/categories`, { name: "Food", type: "expense" })).category.id as string;
    const add = (body: object) => send("post", "/transactions", { date: new Date().toISOString(), groupId: group, accountId: card, ...body });
    await add({ type: "expense", name: "Hotel", amount: "100", executionCurrency: "USD", accountAmount: "1700", categoryId: food });
    await add({ type: "income", name: "Payment", amount: "500", creditCardKind: "payment" });
    await add({ type: "income", name: "Refund", amount: "200", creditCardKind: "refund", expenseOffsetCategoryId: food });

    const { summary } = (await send("get", `/groups/${group}`)).group;
    expect(summary).toMatchObject({ totalIncome: 0, totalExpenses: 1500, currency: "MXN" });
    const report = (await send("get", `/reports/summary?groupId=${group}`)).summary;
    expect(report).toMatchObject({ totalNetIncome: 0, totalNetExpenses: 1500 });
  });
});
