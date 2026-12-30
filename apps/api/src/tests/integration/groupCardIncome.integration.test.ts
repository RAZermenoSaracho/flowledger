import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see docs/development/testing.md).
let app: Express;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe("card credits in group totals (real Postgres)", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
  }, 180_000);
  afterAll(stopTestDatabase);

  it("takes card refunds off group expense and counts no card credit as income, before and after card deletion", async () => {
    const auth = await createAuthedUser(app);
    const headers = { Authorization: `Bearer ${auth.token}` };
    const send = async (method: "get" | "post" | "delete", url: string, body?: object) => {
      const res = await request(app)[method](url).set(headers).send(body);
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      return res.body as Json;
    };
    const account = async (body: object) => (await send("post", "/accounts", { currency: "USD", ...body })).account.id as string;
    const checking = await account({ name: "Checking", type: "checking" });
    const card = await account({ name: "Card", type: "credit_card", creditLimit: "5000" });
    const group = (await send("post", "/groups", { name: "Trip" })).group.id as string;
    const food = (await send("post", `/groups/${group}/categories`, { name: "Food", type: "expense" })).category.id as string;
    const add = (body: object) => send("post", "/transactions", { date: new Date().toISOString(), groupId: group, ...body });
    await add({ type: "expense", name: "Hotel", amount: "1000", accountId: card, categoryId: food });
    await add({ type: "income", name: "Payment", amount: "500", accountId: card, creditCardKind: "payment" });
    await add({ type: "income", name: "Refund", amount: "200", accountId: card, creditCardKind: "refund", expenseOffsetCategoryId: food });
    const summary = async () => (await send("get", `/groups/${group}`)).group.summary;
    const expected = { totalIncome: 0, totalExpenses: 800, balance: -800 };
    expect(await summary()).toMatchObject(expected);

    await send("delete", `/accounts/${card}?confirm=true`);
    expect(await summary()).toMatchObject(expected);

    // A reimbursement outside a card reduces expense the same way.
    await add({ type: "income", name: "Paid back", amount: "100", accountId: checking, expenseOffsetCategoryId: food });
    expect(await summary()).toMatchObject({ totalIncome: 0, totalExpenses: 700 });
  });
});
