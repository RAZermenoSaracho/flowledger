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

  it("does not count card income as group income, before or after the card is deleted", async () => {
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
    const date = new Date().toISOString();
    const add = (body: object) => send("post", "/transactions", { date, groupId: group, ...body });
    await add({ type: "income", name: "Pot", amount: "1000", accountId: checking });
    await add({ type: "expense", name: "Hotel", amount: "800", accountId: card });
    await add({ type: "income", name: "Payment", amount: "500", accountId: card, creditCardKind: "payment" });
    const summary = async () => (await send("get", `/groups/${group}`)).group.summary;
    const expected = { totalIncome: 1000, totalExpenses: 800, balance: 200 };
    expect(await summary()).toMatchObject(expected);

    await send("delete", `/accounts/${card}?confirm=true`);
    expect(await summary()).toMatchObject(expected);
  });
});
