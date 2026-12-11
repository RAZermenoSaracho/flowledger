import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see CLAUDE.local.md). A transaction keeps its link to an archived
// account: unrelated edits succeed on REST, /v1 and MCP, while creating or re-pointing to an archived account is refused.

let app: Express;
let server: Server;
let baseUrl: string;
let mcp: Client;
let jwt: string;
let key: string;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const account = (name: string) =>
  request(app).post("/accounts").set(bearer(jwt)).send({ name, type: "checking", currency: "USD" }).then((r) => r.body.account.id as string);

describe("archived account on a transaction", () => {
  let oldId: string;
  let otherId: string;
  let activeId: string;
  let expenseId: string;
  let transferId: string;

  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = loopbackOrigin(server);
    ({ token: jwt } = await createAuthedUser(app));
    key = (await request(app).post("/users/me/api-keys").set(bearer(jwt)).send({ name: "k", allowWrite: true, lifetime: "1m" })).body.key;
    mcp = new Client({ name: "test", version: "1.0.0" });
    await mcp.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: bearer(key) } }));

    [oldId, otherId, activeId] = [await account("Old"), await account("Other"), await account("Active")];
    const base = { amount: "10", date: "2026-11-05", executionCurrency: "USD" };
    expenseId = (await request(app).post("/transactions").set(bearer(jwt)).send({ ...base, name: "Lunch", type: "expense", accountId: oldId })).body.transaction.id;
    transferId = (
      await request(app).post("/transactions").set(bearer(jwt)).send({ ...base, name: "Move", type: "transfer", accountId: activeId, transferToAccountId: otherId })
    ).body.transaction.id;
    expect((await request(app).post(`/accounts/${oldId}/archive`).set(bearer(jwt))).status).toBe(200);
    expect((await request(app).post(`/accounts/${otherId}/archive`).set(bearer(jwt))).status).toBe(200);
  }, 180_000);

  afterAll(async () => {
    await mcp?.close();
    await new Promise((resolve) => server?.close(resolve));
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  it("accepts an unrelated edit and a resent unchanged archived account on REST, /v1 and MCP", async () => {
    const rest = await request(app).put(`/transactions/${expenseId}`).set(bearer(jwt)).send({ name: "REST", accountId: oldId });
    expect(rest.status, JSON.stringify(rest.body)).toBe(200);
    const v1 = await request(app).put(`/v1/transactions/${expenseId}`).set(bearer(key)).send({ name: "V1", accountId: oldId });
    expect(v1.status, JSON.stringify(v1.body)).toBe(200);
    const tool = (await mcp.callTool({ name: "update_transaction", arguments: { id: expenseId, name: "MCP", accountId: oldId } })) as { isError?: boolean };
    expect(tool.isError).toBeFalsy();
    const dest = await request(app).put(`/transactions/${transferId}`).set(bearer(jwt)).send({ name: "T", transferToAccountId: otherId });
    expect(dest.status, JSON.stringify(dest.body)).toBe(200);
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: expenseId } })).accountId).toBe(oldId);
  });

  it("rejects re-pointing to an archived account and creating with one, on every surface", async () => {
    const rest = await request(app).put(`/transactions/${transferId}`).set(bearer(jwt)).send({ accountId: oldId });
    expect(rest.status).toBe(400);
    const v1 = await request(app).put(`/v1/transactions/${transferId}`).set(bearer(key)).send({ transferToAccountId: oldId });
    expect(v1.status).toBe(400);
    const tool = (await mcp.callTool({ name: "update_transaction", arguments: { id: transferId, accountId: oldId } })) as { isError?: boolean };
    expect(tool.isError).toBe(true);
    const create = await request(app).post("/transactions").set(bearer(jwt)).send({ name: "N", type: "expense", amount: "1", date: "2026-11-05", executionCurrency: "USD", accountId: oldId });
    expect(create.status).toBe(400);
  });
});
