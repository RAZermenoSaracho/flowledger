import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker. Account asset rules across the web API, /v1, MCP and the migration.
let app: Express;
let server: Server;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];
let userId: string;
let auth: { Authorization: string };
let keyAuth: { Authorization: string };
let mcp: Client;

type Item = Record<string, unknown>;

const btc: Item = { kind: "crypto", code: "BTC", quantity: "1", manualUnitPrice: "100", manualPriceCurrency: "USD" };

async function create(type: string, extra: Item = {}) {
  const response = await request(app)
    .post("/accounts")
    .set(auth)
    .send({ name: `Acct ${Math.random()}`, type, currency: "USD", initialBalance: "0", ...extra });
  expect(response.status).toBe(201);
  return response.body.account as { id: string; acceptsCrypto: boolean };
}

const patch = (id: string, upsert: Item[], remove: string[] = []) =>
  request(app).patch(`/accounts/${id}/holdings`).set(auth).send({ upsert, remove });
const put = (id: string, body: Item) => request(app).put(`/accounts/${id}`).set(auth).send(body);
const stored = (id: string) => prisma.account.findUniqueOrThrow({ where: { id }, include: { holdings: true } });
const points = (accountId: string) =>
  prisma.manualPricePoint.findMany({ where: { holding: { accountId } }, orderBy: [{ createdAt: "asc" }, { price: "asc" }] });

beforeAll(async () => {
  await startTestDatabase();
  app = (await import("../../app.js")).app;
  prisma = (await import("../../db/prisma.js")).prisma;
  const owner = await createAuthedUser(app, { name: "Owner", email: "asset-rules@example.com" });
  userId = owner.user.id;
  auth = { Authorization: `Bearer ${owner.token}` };
  const key = await request(app).post("/users/me/api-keys").set(auth).send({ name: "rw", allowWrite: true, lifetime: "1m" });
  keyAuth = { Authorization: `Bearer ${key.body.key}` };
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  mcp = new Client({ name: "assets", version: "1.0.0" });
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(`${loopbackOrigin(server)}/mcp`), { requestInit: { headers: keyAuth } })
  );
}, 120_000);

afterAll(async () => {
  await mcp?.close();
  server?.close();
  await prisma?.$disconnect();
  await stopTestDatabase();
});

describe("account asset rules", () => {
  it("keeps a stock-only account free of crypto until it accepts it, on every surface", async () => {
    const account = await create("investment");
    expect(account.acceptsCrypto).toBe(false);

    const refused = await mcp.callTool({ name: "update_holdings", arguments: { id: account.id, upsert: [btc] } });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toContain("does not accept crypto");
    for (const response of [
      await patch(account.id, [btc]),
      await request(app).patch(`/v1/accounts/${account.id}/holdings`).set(keyAuth).send({ upsert: [btc] })
    ]) {
      expect(response.status).toBe(400);
      expect(response.body.issues.fieldErrors.kind).toHaveLength(1);
    }
    expect((await stored(account.id)).holdings).toEqual([]);

    await mcp.callTool({ name: "update_account", arguments: { id: account.id, acceptsCrypto: true } });
    expect((await patch(account.id, [btc])).status).toBe(200);
    for (const response of [
      await put(account.id, { acceptsCrypto: false }),
      await request(app).put(`/v1/accounts/${account.id}`).set(keyAuth).send({ acceptsCrypto: false })
    ]) {
      expect(response.status).toBe(400);
      expect(response.body.issues.fieldErrors.acceptsCrypto).toHaveLength(1);
    }
    expect((await stored(account.id)).acceptsCrypto).toBe(true);

    const listed = await mcp.callTool({ name: "list_accounts", arguments: {} });
    expect(JSON.stringify(listed.content)).toContain("acceptsCrypto");
  });

  it("rejects the setting on other types through create on web, /v1 and MCP", async () => {
    const body = { name: "Nope", type: "checking", currency: "USD", initialBalance: "0", acceptsCrypto: true };
    expect((await request(app).post("/accounts").set(auth).send(body)).status).toBe(400);
    expect((await request(app).post("/v1/accounts").set(keyAuth).send(body)).status).toBe(400);
    expect((await mcp.callTool({ name: "create_account", arguments: body })).isError).toBe(true);
    expect(await prisma.account.count({ where: { userId, name: "Nope" } })).toBe(0);
  });

  it("lets a crypto account hold cash but not stock, and follows retyping", async () => {
    const account = await create("crypto");
    expect((await patch(account.id, [btc, { kind: "fiat", code: "USD", quantity: "5" }])).status).toBe(400);
    expect((await patch(account.id, [btc])).status).toBe(200);
    expect((await patch(account.id, [{ ...btc, kind: "stock", code: "AAPL" }])).status).toBe(400);
    const holdings = await request(app).get(`/accounts/${account.id}/holdings`).set(auth);
    expect((await patch(account.id, [{ kind: "fiat", code: "EUR", quantity: "5" }])).status).toBe(200);
    expect(holdings.body.valuation).toMatchObject({ value: "100.00", status: "complete" });

    expect((await put(account.id, { type: "investment", acceptsCrypto: false })).status).toBe(400);
    expect((await put(account.id, { type: "investment" })).body.account.acceptsCrypto).toBe(true);
    expect((await put(account.id, { type: "crypto" })).body.account.acceptsCrypto).toBe(false);
  });

  it("never lets an untick and a crypto add both commit", async () => {
    for (let run = 0; run < 3; run++) {
      const account = await create("investment", { acceptsCrypto: true });
      await Promise.all([put(account.id, { acceptsCrypto: false }), patch(account.id, [btc])]);
      const after = await stored(account.id);
      expect(after.acceptsCrypto || after.holdings.length === 0).toBe(true);
    }
  });

  it("keeps every manual price, and nothing for quantity edits, clearing or a rejected change set", async () => {
    const account = await create("investment");
    const gold = { kind: "other", name: "Gold", quantity: "1", manualUnitPrice: "100", manualPriceCurrency: "USD" };
    const cash = { kind: "fiat", code: "EUR", quantity: "1" };
    await patch(account.id, [gold, cash]);
    const id = (await stored(account.id)).holdings.find((holding) => holding.kind === "other")!.id;
    await patch(account.id, [{ id, manualUnitPrice: "120", manualPriceCurrency: "USD" }]);
    await patch(account.id, [{ id, quantity: "2" }]);
    // The duplicate cash is found only after the price and its history point were written, so both must roll back.
    expect((await patch(account.id, [{ id, manualUnitPrice: "130", manualPriceCurrency: "USD" }, cash])).status).toBe(409);
    expect((await points(account.id)).map((point) => point.price.toString())).toEqual(["100", "120"]);

    expect((await stored(account.id)).holdings.find((holding) => holding.id === id)!.manualUnitPrice!.toString()).toBe("120");

    await patch(account.id, [], [id]);
    expect(await points(account.id)).toEqual([]);
  });
});

describe("migration data statements", () => {
  const sql = readFileSync(
    new URL(
      "../../../../../database/prisma/migrations/20261231000000_account_asset_capabilities/migration.sql",
      import.meta.url
    ),
    "utf8"
  );
  const statement = (start: string) => {
    const from = sql.indexOf(start);
    expect(from).toBeGreaterThan(-1);
    return sql.slice(from, sql.indexOf(";", from));
  };

  it("flags only investment accounts that hold crypto, copies only manual prices and changes no value", async () => {
    const owner = await createAuthedUser(app, { name: "Legacy", email: "asset-legacy@example.com" });
    const account = (type: "investment" | "crypto", isArchived = false) =>
      prisma.account.create({ data: { userId: owner.user.id, name: `${type} ${Math.random()}`, type, isArchived } });
    const holding = (accountId: string, kind: "crypto" | "stock", code: string, price?: string) =>
      prisma.holding.create({
        data: {
          userId: owner.user.id,
          accountId,
          kind,
          code,
          quantity: "2",
          ...(price ? { manualUnitPrice: price, manualPriceCurrency: "USD", manualPricedAt: new Date("2026-01-01T00:00:00Z") } : {})
        }
      });
    const withCrypto = await account("investment");
    const archived = await account("investment", true);
    const stocksOnly = await account("investment");
    const wallet = await account("crypto");
    await holding(withCrypto.id, "crypto", "BTC", "50");
    await holding(archived.id, "crypto", "ETH");
    await holding(stocksOnly.id, "stock", "AAPL", "10");
    await holding(wallet.id, "crypto", "BTC");
    const ids = [withCrypto.id, archived.id, stocksOnly.id, wallet.id];
    const token = { Authorization: `Bearer ${owner.token}` };
    const figures = async () => [
      (await request(app).get("/accounts").set(token)).body.accounts.map(
        (row: { id: string; holdingsValuation: unknown }) => [row.id, row.holdingsValuation]
      ),
      (await request(app).get("/reports/financial-overview").set(token)).body.netWorth
    ];
    const before = await figures();
    expect(before[1]).toBeDefined();

    await prisma.$executeRawUnsafe(statement('UPDATE "Account"'));
    await prisma.$executeRawUnsafe(statement('INSERT INTO "ManualPricePoint"'));

    const flags = await prisma.account.findMany({ where: { id: { in: ids } }, select: { id: true, acceptsCrypto: true } });
    expect(Object.fromEntries(flags.map((row) => [row.id, row.acceptsCrypto]))).toEqual({
      [withCrypto.id]: true,
      [archived.id]: true,
      [stocksOnly.id]: false,
      [wallet.id]: false
    });
    const copied = await prisma.manualPricePoint.findMany({ where: { holding: { userId: owner.user.id } } });
    expect(copied.map((point) => [point.price.toString(), point.currency]).sort()).toEqual([["10", "USD"], ["50", "USD"]]);
    expect(await figures()).toEqual(before);
  });
});
