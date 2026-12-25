import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, closingDateOf, periodIndexContaining, startOfLocalDay } from "../../modules/accounts/utils/creditCardCycle.js";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see docs/development/testing.md).
let app: Express;
let server: Server;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ZONE = "America/Mexico_City";
const CYCLE = { statementClosingDay: 20, paymentDueRule: "day_of_next_month", paymentDueValue: 20, billingTimeZone: ZONE } as const;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

let jwt: string;
let debitId: string;
let categoryId: string;
let writeKey: string;
let readKey: string;
let foreignKey: string;
let writeMcp: Client;
let readMcp: Client;
/** An instant inside the latest closed period. */
let inClosed: string;

async function ok<T extends { status: number; body: Json }>(res: T) {
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  return res.body;
}

const post = (path: string, body: Json) => request(app).post(path).set(bearer(jwt)).send(body);
const get = async (path: string) => ok(await request(app).get(path).set(bearer(jwt)));

async function connect(baseUrl: string, key: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: bearer(key) } }));
  return client;
}

/** A card owing 15000 on its latest closed period plus 3000 bought today (18000 total). */
async function createCard(name: string) {
  const id = (await ok(await post("/accounts", { name, type: "credit_card", currency: "MXN", creditLimit: "50000", ...CYCLE }))).account.id as string;
  for (const [amount, date] of [["15000", inClosed], ["3000", new Date().toISOString()]]) {
    await ok(await post("/transactions", { name: "Purchase", amount, type: "expense", date, accountId: id, categoryId }));
  }
  return id;
}

const billing = (cardId: string) => get(`/accounts/${cardId}/credit-card`);
const patch = (cardId: string, key: string, body: Json, token = jwt, prefix = "") =>
  request(app).patch(`${prefix}/accounts/${cardId}/credit-card/periods/${key}`).set(bearer(token)).send(body);

/** Everything the amount must not change: stored rows plus every ledger-derived response. */
async function snapshot() {
  const month = new Date().toISOString().slice(0, 7);
  const report = await Promise.all(
    [
      "/accounts",
      "/transactions",
      "/transactions/summary",
      `/reports/summary?month=${month}`,
      "/reports/by-category",
      "/reports/monthly-cashflow",
      "/reports/financial-overview"
    ].map(async (path) => {
      const body = await get(path);
      if (body.meta) delete body.meta.executionTime;
      return body;
    })
  );
  return JSON.stringify({
    report,
    transactions: await prisma.transaction.findMany({ orderBy: { id: "asc" } }),
    accounts: await prisma.account.findMany({ orderBy: { id: "asc" } })
  });
}

describe("confirmed credit card statement amount (real Postgres)", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
    server = app.listen(0);
    const baseUrl = loopbackOrigin(server);

    jwt = (await createAuthedUser(app)).token;
    debitId = (await ok(await post("/accounts", { name: "Debit", type: "checking", currency: "MXN", initialBalance: "50000" }))).account.id;
    categoryId = (await ok(await post("/categories", { name: "Food", type: "expense" }))).category.id;
    const key = async (token: string, allowWrite: boolean) =>
      (await ok(await request(app).post("/users/me/api-keys").set(bearer(token)).send({ name: "k", allowWrite, lifetime: "1m" }))).key as string;
    writeKey = await key(jwt, true);
    readKey = await key(jwt, false);
    foreignKey = await key((await createAuthedUser(app)).token, true);
    writeMcp = await connect(baseUrl, writeKey);
    readMcp = await connect(baseUrl, readKey);

    const closing = closingDateOf(CYCLE, periodIndexContaining(CYCLE, new Date()) - 1);
    inClosed = new Date(startOfLocalDay(addDays(closing, -5), ZONE).getTime() + 12 * 3_600_000).toISOString();
  }, 180_000);

  afterAll(async () => {
    await writeMcp?.close();
    await readMcp?.close();
    server?.close();
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  it("leaves ledger, balances, net worth and reports identical through set, edit and reset", async () => {
    const cardId = await createCard("Invariant");
    const base = await billing(cardId);
    const key = base.periods[1].key as string;
    const before = await snapshot();

    for (const [amount, current] of [["10000", "8000"], ["12000", "6000"], ["20000", "-2000"]] as const) {
      const period = await ok(await patch(cardId, key, { statementAmount: amount }));
      expect(period).toMatchObject({ statementAmount: amount, closingDebt: "15000", remaining: amount });
      const body = await billing(cardId);
      expect(body.current).toMatchObject({ remaining: amount, currentPeriodAmount: current, closingDebt: "15000" });
      expect(body.metrics).toEqual(base.metrics);
      expect(await snapshot()).toBe(before);
      expect(await prisma.creditCardPeriodOverride.count({ where: { accountId: cardId } })).toBe(1);
    }

    const movedDue = base.periods[1].dueDate as string;
    await ok(await patch(cardId, key, { dueDate: movedDue }));
    await ok(await patch(cardId, key, { statementAmount: null }));
    expect(await prisma.creditCardPeriodOverride.findFirstOrThrow({ where: { accountId: cardId } })).toMatchObject({ statementAmount: null });
    expect((await billing(cardId)).periods[1]).toMatchObject({ dueAdjusted: true, remaining: "15000", statementAmount: null });
    await ok(await patch(cardId, key, { dueDate: null }));
    expect(await billing(cardId)).toEqual(base);
    expect(await snapshot()).toBe(before);
  }, 120_000);

  it("counts a payment made before the entry and one made after it the same way", async () => {
    const [first, second] = [await createCard("Before"), await createCard("After")];
    const key = (await billing(first)).periods[1].key as string;
    const pay = async (cardId: string) =>
      ok(await post("/transactions", { name: "Pay", amount: "4000", type: "transfer", date: new Date().toISOString(), accountId: debitId, transferToAccountId: cardId }));
    await pay(first);
    await ok(await patch(first, key, { statementAmount: "10000" }));
    await ok(await patch(second, key, { statementAmount: "10000" }));
    await pay(second);

    for (const cardId of [first, second]) {
      const body = await billing(cardId);
      expect(body.metrics.debt).toBe("14000");
      expect(body.current).toMatchObject({ remaining: "6000", currentPeriodAmount: "8000" });
    }
  }, 60_000);

  it("web, /v1 and MCP write through the same service and read identical figures", async () => {
    const cardId = await createCard("Parity");
    const key = (await billing(cardId)).periods[1].key as string;
    const rows = await prisma.transaction.count();
    const read = async () => {
      const web = await billing(cardId);
      expect((await request(app).get(`/v1/accounts/${cardId}/credit-card`).set(bearer(readKey))).body).toEqual(web);
      expect((await readMcp.callTool({ name: "get_credit_card", arguments: { id: cardId } })).structuredContent).toEqual(web);
      return web.current;
    };

    const lines = vi.spyOn(process.stdout, "write");
    const viaV1 = await ok(await patch(cardId, key, { statementAmount: "10000" }, writeKey, "/v1"));
    await vi.waitFor(() => expect(lines.mock.calls.flat().join("\n")).toContain("account.credit-card.period.update"));
    expect(viaV1).toMatchObject({ key, statementAmount: "10000", carriedForward: "5000" });
    expect(await read()).toMatchObject({ remaining: "10000", currentPeriodAmount: "8000" });

    const set = await writeMcp.callTool({ name: "update_credit_card_period", arguments: { id: cardId, key, statementAmount: "11000" } });
    expect(set.isError, JSON.stringify(set)).toBeFalsy();
    expect((set.structuredContent as Json).period).toMatchObject({ statementAmount: "11000" });
    expect(await read()).toMatchObject({ remaining: "11000", currentPeriodAmount: "7000" });
    expect(lines.mock.calls.flat().join("\n")).toContain("mcp.update_credit_card_period");
    lines.mockRestore();

    const reset = await writeMcp.callTool({ name: "update_credit_card_period", arguments: { id: cardId, key, statementAmount: null } });
    expect(reset.isError).toBeFalsy();
    expect(await read()).toMatchObject({ remaining: "15000", statementAmount: null });
    expect(await prisma.transaction.count()).toBe(rows);
  }, 60_000);

  it("refuses read credentials, other users and invalid values without storing anything", async () => {
    const cardId = await createCard("Guarded");
    const periods = (await billing(cardId)).periods;
    const key = periods[1].key as string;

    expect((await patch(cardId, key, { statementAmount: "1" }, readKey, "/v1")).status).toBe(403);
    expect((await patch(cardId, key, { statementAmount: "1" }, foreignKey, "/v1")).status).toBe(404);
    expect((await patch(debitId, key, { statementAmount: "1" }, writeKey, "/v1")).status).toBe(404);
    expect((await readMcp.listTools()).tools.map((tool) => tool.name)).not.toContain("update_credit_card_period");
    for (const statementAmount of ["-1", "1.001", 5]) {
      expect((await patch(cardId, key, { statementAmount })).status).toBe(400);
    }
    expect((await patch(cardId, periods[0].key, { statementAmount: "1" })).status).toBe(400);
    expect(await prisma.creditCardPeriodOverride.count({ where: { accountId: cardId } })).toBe(0);
  }, 60_000);

  it("keeps a confirmed month resettable after the transaction that created it is deleted", async () => {
    const closing = closingDateOf(CYCLE, periodIndexContaining(CYCLE, new Date()) - 3);
    const date = new Date(startOfLocalDay(addDays(closing, -5), ZONE).getTime() + 12 * 3_600_000).toISOString();
    const create = async (name: string) => {
      const accountId = (await ok(await post("/accounts", { name, type: "credit_card", currency: "MXN", ...CYCLE }))).account.id as string;
      const purchase = await ok(await post("/transactions", { name: "Old", amount: "100", type: "expense", date, accountId, categoryId }));
      const key = (await billing(accountId)).periods.at(-1).key as string;
      await ok(await patch(accountId, key, { statementAmount: "100" }));
      expect((await request(app).delete(`/transactions/${purchase.transaction.id}`).set(bearer(jwt))).status).toBeLessThan(300);
      return { accountId, key };
    };
    const kept = await create("Backdated");
    const leaving = await create("Leaving");
    const update = (id: string, body: Json) => request(app).put(`/accounts/${id}`).set(bearer(jwt)).send(body);

    expect((await billing(kept.accountId)).periods.at(-1)).toMatchObject({ key: kept.key, statementAmount: "100" });
    expect((await update(kept.accountId, { currency: "USD" })).status).toBe(400);
    await ok(await patch(kept.accountId, kept.key, { statementAmount: null }));
    await ok(await update(kept.accountId, { currency: "USD" }));

    await ok(await update(leaving.accountId, { type: "checking", currency: "USD" }));
    expect(await prisma.creditCardPeriodOverride.count({ where: { accountId: leaving.accountId } })).toBe(0);
  }, 60_000);

  it("keeps one row when two edits run concurrently, and blocks a currency change while it is stored", async () => {
    const cardId = (await ok(await post("/accounts", { name: "Empty", type: "credit_card", currency: "MXN", ...CYCLE }))).account.id as string;
    await prisma.account.update({ where: { id: cardId }, data: { createdAt: new Date(inClosed) } });
    const key = (await billing(cardId)).periods[1].key as string;

    const results = await Promise.all(["100", "200"].map((statementAmount) => patch(cardId, key, { statementAmount })));
    expect(results.every((res) => [200, 409].includes(res.status))).toBe(true);
    expect(await prisma.creditCardPeriodOverride.count({ where: { accountId: cardId } })).toBe(1);

    const change = () => request(app).put(`/accounts/${cardId}`).set(bearer(jwt)).send({ currency: "USD" });
    expect((await change()).status).toBe(400);
    await ok(await patch(cardId, key, { statementAmount: null }));
    await ok(await change());
  }, 60_000);
});
