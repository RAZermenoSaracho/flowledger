import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";
import { loopbackOrigin } from "../helpers/loopback.js";

// Cross-module integration test (needs Docker): /v1 and MCP store a bare date at local noon and find it by a bare-date filter.
let app: Express;
let server: Server;
let baseUrl: string;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function actor(timeZone?: string) {
  const user = await createAuthedUser(app);
  const bearer = { Authorization: `Bearer ${user.token}` };
  if (timeZone) {
    const saved = await request(app).patch("/users/me").set(bearer).send({ name: user.user.name, email: user.user.email, timeZone });
    expect(saved.status).toBe(200);
  }
  const accountId = (await request(app).post("/accounts").set(bearer).send({ name: "Cash", type: "cash", currency: "USD" })).body.account.id as string;
  const categoryId = (await request(app).post("/categories").set(bearer).send({ name: "Food", type: "expense" })).body.category.id as string;
  const key = (await request(app).post("/users/me/api-keys").set(bearer).send({ name: "k", allowWrite: true, lifetime: "1m" })).body.key as string;
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
  return { key, client, accountId, categoryId };
}

async function tool(client: Client, name: string, args: Record<string, unknown>) {
  const result = (await client.callTool({ name, arguments: args })) as { isError?: boolean; structuredContent?: Json };
  expect(result.isError).toBeFalsy();
  return result.structuredContent as Json;
}

describe("unified transaction datetime on /v1 and MCP", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
    baseUrl = loopbackOrigin(server);
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await stopTestDatabase();
  });

  const cases = [
    { label: "request time zone", profile: undefined, zone: "America/Los_Angeles", stored: "2026-11-01T20:00:00.000Z" },
    { label: "profile time zone", profile: "America/Mexico_City", zone: undefined, stored: "2026-11-01T18:00:00.000Z" }
  ];

  for (const c of cases) {
    it(`stores 12:00 local and finds it by a bare date via /v1 and MCP (${c.label})`, async () => {
      const a = await actor(c.profile);
      const body = { name: "t", amount: "1", type: "expense", date: "2026-11-01", accountId: a.accountId, categoryId: a.categoryId, ...(c.zone ? { timeZone: c.zone } : {}) };

      const viaV1 = await request(app).post("/v1/transactions").set("Authorization", `Bearer ${a.key}`).send(body);
      expect(viaV1.status, JSON.stringify(viaV1.body)).toBe(201);
      expect(viaV1.body.transaction.date).toBe(c.stored);
      const query = encodeURIComponent(JSON.stringify({ where: { field: "date", op: "=", value: "2026-11-01" } }));
      const listed = await request(app).get(`/v1/transactions?query=${query}${c.zone ? `&timeZone=${c.zone}` : ""}`).set("Authorization", `Bearer ${a.key}`);
      expect(listed.status).toBe(200);
      expect((listed.body.data as { date: string }[]).map((r) => r.date)).toEqual([c.stored]);

      const created = await tool(a.client, "create_transaction", { ...body, name: "m" });
      expect(created.transaction.date).toBe(c.stored);
      const found = await tool(a.client, "search_transactions", { dateFrom: "2026-11-01", dateTo: "2026-11-01", ...(c.zone ? { timeZone: c.zone } : {}) });
      expect((found.data as { date: string }[]).map((r) => r.date)).toEqual([c.stored, c.stored]);
    });
  }
});
