import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker (see docs/development/testing.md).
let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];
let server: Server;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function actor() {
  const { token, user } = await createAuthedUser(app);
  const auth = { Authorization: `Bearer ${token}` };
  const account = async (body: Json) => {
    const res = await request(app).post("/accounts").set(auth).send({ currency: "USD", ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.account.id as string;
  };
  const put = (id: string, body: Json) => request(app).put(`/accounts/${id}`).set(auth).send(body);
  const listed = async (id: string) =>
    ((await request(app).get("/accounts").set(auth)).body.accounts as Json[]).find((a) => a.id === id)!;
  const key = async (allowWrite: boolean) =>
    (await request(app).post("/users/me/api-keys").set(auth).send({ name: "k", allowWrite, lifetime: "1m" })).body.key as string;
  return { user, auth, account, put, listed, key };
}

async function mcp(key: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${loopbackOrigin(server)}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } }
    })
  );
  return client;
}

const nextYear = `${new Date().getUTCFullYear() + 1}-06-15`;

describe("account savings goals (real Postgres)", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
    server = app.listen(0);
  }, 180_000);

  afterAll(async () => {
    server?.close();
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  it("reports progress from the balance without changing balances or net worth", async () => {
    const a = await actor();
    const id = await a.account({ name: "Trip", type: "savings", initialBalance: "250" });
    const before = await a.listed(id);
    expect(before.goal).toBeNull();

    const res = await a.put(id, { goalAmount: "1000", goalDate: nextYear });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.account.goalAmount).toBe("1000");

    const after = await a.listed(id);
    expect(after).toMatchObject({ goalAmount: "1000", goalDate: nextYear });
    expect(after.goal).toMatchObject({ target: "1000", targetDate: nextYear, current: "250", remaining: "750", percent: 25, overdue: false, partial: false });
    expect(Number(after.goal.requiredPerMonth)).toBeGreaterThan(0);
    expect(after.currentBalance).toBe(before.currentBalance);
    expect(await prisma.transaction.count({ where: { userId: a.user.id } })).toBe(0);
  });

  it("accepts a past date as overdue and follows a negative balance", async () => {
    const a = await actor();
    const id = await a.account({ name: "Late", type: "checking", initialBalance: "-40" });
    expect((await a.put(id, { goalAmount: "100", goalDate: "2020-01-01" })).status).toBe(200);
    expect((await a.listed(id)).goal).toMatchObject({ current: "-40", remaining: "140", percent: 0, overdue: true, requiredPerMonth: null });
  });

  it("rejects cards and clears the goal on a type or currency change", async () => {
    const a = await actor();
    const card = await a.account({ name: "Card", type: "credit_card" });
    expect((await a.put(card, { goalAmount: "10" })).status).toBe(400);

    const id = await a.account({ name: "S", type: "savings" });
    await a.put(id, { goalAmount: "10", goalDate: nextYear });
    await a.put(id, { currency: "MXN" });
    expect(await prisma.account.findUniqueOrThrow({ where: { id } })).toMatchObject({ goalAmount: null, goalDate: null });

    await a.put(id, { goalAmount: "10" });
    await a.put(id, { type: "credit_card" });
    expect(await a.listed(id)).toMatchObject({ goalAmount: null, goal: null });
  });

  it("hides the goal while archived and returns it on restore", async () => {
    const a = await actor();
    const id = await a.account({ name: "S", type: "savings" });
    await a.put(id, { goalAmount: "10" });
    await request(app).post(`/accounts/${id}/archive`).set(a.auth);
    expect((await a.listed(id)).goal).toBeNull();
    await request(app).post(`/accounts/${id}/restore`).set(a.auth);
    expect((await a.listed(id)).goal).toMatchObject({ target: "10" });
  });

  it("measures holdings accounts by holdings value and labels partial and outdated values", async () => {
    const a = await actor();
    const id = await a.account({ name: "Broker", type: "investment" });
    await a.put(id, { goalAmount: "1000" });
    expect((await a.listed(id)).goal).toMatchObject({ current: "0", partial: true });

    const add = (upsert: Json[]) => request(app).patch(`/accounts/${id}/holdings`).set(a.auth).send({ upsert });
    expect((await add([{ kind: "fiat", code: "USD", quantity: "400" }])).status).toBe(200);
    expect((await a.listed(id)).goal).toMatchObject({ current: "400", percent: 40, partial: false });

    await prisma.securityQuote.create({
      data: { symbol: "OLD", exchange: "XNAS", price: "10", currency: "USD", quotedAt: new Date("2020-01-01"), checkedAt: new Date("2020-01-01"), failedAt: new Date("2020-01-02") }
    });
    await prisma.holding.create({
      data: { userId: a.user.id, accountId: id, kind: "stock", code: "OLD", exchange: "XNAS", quoteCurrency: "USD", quantity: "1" }
    });
    expect((await a.listed(id)).goal).toMatchObject({ current: "410", partial: false });
    expect((await a.listed(id)).holdingsValuation.outdatedAsOf).not.toBeNull();

    await prisma.holding.create({ data: { userId: a.user.id, accountId: id, kind: "stock", code: "NONE", quantity: "1" } });
    expect((await a.listed(id)).goal).toMatchObject({ partial: true });
  });

  it("keeps the target date when a currency change states an amount, even the same one", async () => {
    const a = await actor();
    const id = await a.account({ name: "S", type: "savings" });
    await a.put(id, { goalAmount: "1000", goalDate: nextYear });
    const res = await a.put(id, { currency: "MXN", goalAmount: "1000" });
    expect(res.body.account, JSON.stringify(res.body)).toMatchObject({ currency: "MXN", goalAmount: "1000", goalDate: nextYear });
  });

  // Each case holds the row in a second transaction, so the request has read the old row before that change commits.
  it.each([
    ["a goal on an account becoming a card", { type: "credit_card", goalAmount: null, goalDate: null }, { goalAmount: "10" }],
    ["a goal on an account changing currency", { currency: "MXN", goalAmount: null, goalDate: null }, { goalAmount: "10" }],
    ["a date on a goal being removed", { goalAmount: null, goalDate: null }, { goalDate: nextYear }]
  ])("cannot write %s", async (_label, concurrent, body) => {
    const a = await actor();
    const id = await a.account({ name: "Race", type: "savings" });
    if ("goalDate" in body) await a.put(id, { goalAmount: "100" });

    let pending!: Promise<{ status: number }>;
    await prisma.$transaction(
      async (tx) => {
        await tx.account.update({ where: { id }, data: concurrent as never });
        pending = a.put(id, body).then((res) => res);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      },
      { timeout: 10_000 }
    );

    expect((await pending).status).toBe(409);
    const row = await prisma.account.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ goalAmount: null, goalDate: null });
  });

  it("isolates users and behaves the same on /v1 and MCP; a read key cannot set a goal", async () => {
    const a = await actor();
    const b = await actor();
    const id = await a.account({ name: "S", type: "savings", initialBalance: "5" });
    const [readKey, writeKey, foreignKey] = [await a.key(false), await a.key(true), await b.key(true)];
    const bearer = (k: string) => ({ Authorization: `Bearer ${k}` });

    expect((await b.put(id, { goalAmount: "1" })).status).toBe(404);
    expect((await request(app).put(`/v1/accounts/${id}`).set(bearer(foreignKey)).send({ goalAmount: "1" })).status).toBe(404);
    expect((await request(app).put(`/v1/accounts/${id}`).set(bearer(readKey)).send({ goalAmount: "1" })).status).toBe(403);
    const foreign = await (await mcp(foreignKey)).callTool({ name: "update_account", arguments: { id, goalAmount: "1" } });
    expect(foreign.isError).toBe(true);
    expect((await prisma.account.findUniqueOrThrow({ where: { id } })).goalAmount).toBeNull();

    const write = await mcp(writeKey);
    expect((await write.callTool({ name: "update_account", arguments: { id, goalAmount: "20", goalDate: nextYear } })).isError).toBeFalsy();
    const viaMcp = (await write.callTool({ name: "list_accounts", arguments: {} })).structuredContent as Json;
    const viaV1 = (await request(app).get("/v1/accounts").set(bearer(readKey))).body;
    expect(viaV1.accounts[0].goal).toMatchObject({ target: "20", current: "5", percent: 25 });
    expect(viaMcp.accounts[0].goal).toEqual(viaV1.accounts[0].goal);
    expect(viaMcp.accounts[0].goalAmount).toBe("20");
  });
});
