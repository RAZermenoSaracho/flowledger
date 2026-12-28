import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";
import { loopbackOrigin } from "../helpers/loopback.js";

// Cross-module integration test: needs Docker (see CLAUDE.local.md). Drives /mcp with the real SDK
// client against a listening app over a testcontainers Postgres.
let app: Express;
let server: Server;
let baseUrl: string;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

type AuthedUser = Awaited<ReturnType<typeof createAuthedUser>>;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type McpResult = { isError?: boolean; structuredContent?: Json; content: { text: string }[] };

async function mintKey(user: AuthedUser, allowWrite: boolean, lifetime = "1m") {
  const response = await request(app)
    .post("/users/me/api-keys")
    .set("Authorization", `Bearer ${user.token}`)
    .send({ name: "mcp-test", allowWrite, lifetime });
  return { key: response.body.key as string, id: response.body.apiKey.id as string };
}

async function connect(key: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } }
    })
  );
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  return (await client.callTool({ name, arguments: args })) as McpResult;
}

function rawPost(headers: Record<string, string>) {
  return fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
  });
}

const txBody = { name: "Coffee", amount: "4.5", type: "expense", date: "2024-03-10" };

const READ_TOOLS = [
  "get_credit_card",
  "get_exchange_rate",
  "get_notification_model",
  "get_profile",
  "get_report",
  "get_transaction",
  "get_transaction_summary",
  "list_accounts",
  "list_blocked_users",
  "list_budgets",
  "list_categories",
  "list_currencies",
  "list_debts",
  "list_groups",
  "list_holdings",
  "list_imported_transactions",
  "list_notification_library",
  "list_notification_model_logs",
  "list_notification_model_queue",
  "list_notification_models",
  "list_notifications",
  "list_settlement_reversals",
  "list_shared_expenses",
  "parse_notification_rules",
  "preview_settlement_approval",
  "search_securities",
  "search_transactions",
  "search_users",
  "test_notification_model",
  "validate_notification_code"
];

const WRITE_TOOLS = [
  "accept_shared_expense",
  "add_group_member",
  "approve_settlement",
  "approve_settlement_reversal",
  "approve_settlements_batch",
  "block_user",
  "cancel_settlement_reversal",
  "create_account",
  "create_category",
  "create_group",
  "create_group_category",
  "create_notification_model",
  "create_shared_expense",
  "create_transaction",
  "delete_account",
  "delete_category",
  "delete_notification_model",
  "delete_settlement",
  "delete_shared_expense",
  "delete_transaction",
  "get_credit_card",
  "get_exchange_rate",
  "get_notification_model",
  "get_profile",
  "get_report",
  "get_transaction",
  "get_transaction_summary",
  "ignore_imported_transactions",
  "import_imported_transactions",
  "install_notification_model",
  "list_accounts",
  "list_blocked_users",
  "list_budgets",
  "list_categories",
  "list_currencies",
  "list_debts",
  "list_groups",
  "list_holdings",
  "list_imported_transactions",
  "list_notification_library",
  "list_notification_model_logs",
  "list_notification_model_queue",
  "list_notification_models",
  "list_notifications",
  "list_settlement_reversals",
  "list_shared_expenses",
  "mark_notifications_read",
  "parse_notification_rules",
  "preview_settlement_approval",
  "publish_notification_model",
  "reject_settlement",
  "reject_settlement_reversal",
  "reject_shared_expense",
  "remove_group_member",
  "request_settlement",
  "request_settlement_reversal",
  "request_settlements_batch",
  "search_securities",
  "search_transactions",
  "search_users",
  "set_account_archived",
  "set_category_archived",
  "set_group_archived",
  "settle_debt_directly",
  "test_notification_model",
  "unblock_user",
  "unignore_imported_transactions",
  "update_account",
  "update_category",
  "update_credit_card_period",
  "update_group",
  "update_group_member_role",
  "update_holdings",
  "update_imported_transaction",
  "update_notification_model",
  "update_notification_model_from_source",
  "update_preferences",
  "update_shared_expense",
  "update_transaction",
  "validate_notification_code",
  "withdraw_settlement"
];

describe("MCP server", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
    server = app.listen(0);
    baseUrl = loopbackOrigin(server);
  }, 120_000);

  afterAll(async () => {
    server?.close();
    await stopTestDatabase();
  });

  it("lists the read tools for a read key and all tools for a write key", async () => {
    const user = await createAuthedUser(app);
    const read = await connect((await mintKey(user, false)).key);
    const write = await connect((await mintKey(user, true)).key);

    expect((await read.listTools()).tools.map((t) => t.name).sort()).toEqual(READ_TOOLS);
    expect((await write.listTools()).tools.map((t) => t.name).sort()).toEqual(WRITE_TOOLS);
  });

  it("advertises every tool input as an object JSON Schema with typed properties", async () => {
    const user = await createAuthedUser(app);
    const write = await connect((await mintKey(user, true)).key);
    const tools = (await write.listTools()).tools;

    for (const tool of tools) expect(tool.inputSchema.type, tool.name).toBe("object");
    const updateAccount = tools.find((t) => t.name === "update_account")!.inputSchema as Json;
    expect(updateAccount.required).toEqual(["id"]);
    expect(updateAccount.properties.id.type).toBe("string");
    expect(updateAccount.properties.currency).not.toHaveProperty("default");
  });

  it("refuses a write tool for a read key and creates nothing", async () => {
    const user = await createAuthedUser(app);
    const client = await connect((await mintKey(user, false)).key);

    const result = await client.callTool({ name: "create_transaction", arguments: txBody }).catch((e) => e);
    const failed = result instanceof Error || (result as McpResult).isError === true;

    expect(failed).toBe(true);
    expect(await prisma.transaction.count({ where: { userId: user.user.id } })).toBe(0);
  });

  it("creates and updates with a write key, isolates users, and matches REST", async () => {
    const owner = await createAuthedUser(app);
    const other = await createAuthedUser(app);
    const client = await connect((await mintKey(owner, true)).key);
    const otherClient = await connect((await mintKey(other, true)).key);

    const created = await call(client, "create_transaction", txBody);
    const id = created.structuredContent!.transaction.id as string;
    expect(created.isError).toBeUndefined();

    const updated = await call(client, "update_transaction", { id, name: "Latte" });
    expect(updated.structuredContent!.transaction.name).toBe("Latte");

    const foreign = await call(otherClient, "update_transaction", { id, name: "Hacked" });
    expect(foreign).toMatchObject({ isError: true, content: [{ text: "Transaction not found" }] });
    expect((await call(otherClient, "search_transactions")).structuredContent!.data).toEqual([]);

    const foreignAccount = await request(app)
      .post("/accounts")
      .set("Authorization", `Bearer ${other.token}`)
      .send({ name: "Theirs", type: "checking", currency: "USD", initialBalance: "0" });
    const badCreate = await call(client, "create_transaction", {
      ...txBody,
      accountId: foreignAccount.body.account?.id ?? "missing"
    });
    expect(badCreate.isError).toBe(true);

    const filter = { type: "expense", dateFrom: "2024-03-01", dateTo: "2024-03-10" };
    const query = JSON.stringify({
      where: {
        and: [
          { field: "date", op: ">=", value: "2024-03-01T00:00:00.000Z" },
          { field: "date", op: "<", value: "2024-03-11T00:00:00.000Z" },
          { field: "type", op: "=", value: "expense" }
        ]
      },
      sort: [{ field: "date", direction: "desc" }],
      pagination: { kind: "offset", page: 1, pageSize: 50 }
    });
    const rest = await request(app)
      .get("/transactions")
      .query({ query })
      .set("Authorization", `Bearer ${owner.token}`);
    const mcp = await call(client, "search_transactions", filter);
    const withoutTiming = ({ meta, ...r }: Json) => ({ ...r, meta: { ...meta, executionTime: 0 } });
    expect(withoutTiming(mcp.structuredContent!)).toEqual(withoutTiming(rest.body));
    expect(mcp.structuredContent!.data).toHaveLength(1);

    const restSummary = await request(app)
      .get("/transactions/summary")
      .query({ query: JSON.stringify({ where: JSON.parse(query).where }) })
      .set("Authorization", `Bearer ${owner.token}`);
    expect((await call(client, "get_transaction_summary", filter)).structuredContent).toEqual(
      restSummary.body
    );

    const restAccounts = await request(app).get("/accounts").set("Authorization", `Bearer ${owner.token}`);
    expect((await call(client, "list_accounts")).structuredContent).toEqual({
      accounts: restAccounts.body.accounts ?? restAccounts.body
    });
    const restCategories = await request(app).get("/categories").set("Authorization", `Bearer ${owner.token}`);
    expect((await call(client, "list_categories")).structuredContent).toEqual({
      categories: restCategories.body.categories ?? restCategories.body
    });
  });

  it("searches a local day with a half-open datetime range", async () => {
    const user = await createAuthedUser(app);
    const client = await connect((await mintKey(user, true)).key);
    for (const [name, date] of [
      ["Before", "2026-11-05T05:59:59.999Z"],
      ["Start", "2026-11-05T06:00:00.000Z"],
      ["Evening", "2026-11-06T05:59:59.999Z"],
      ["End", "2026-11-06T06:00:00.000Z"]
    ] as const) {
      const created = await call(client, "create_transaction", { ...txBody, name, date });
      expect(created.isError).toBeUndefined();
    }

    const result = await call(client, "search_transactions", {
      dateFrom: "2026-11-05T06:00:00.000Z",
      dateTo: "2026-11-06T06:00:00.000Z"
    });

    expect((result.structuredContent!.data as { name: string }[]).map((t) => t.name)).toEqual([
      "Evening",
      "Start"
    ]);
  });

  it("matches /v1 with an API key for reads and refuses a read key's write the same way", async () => {
    const user = await createAuthedUser(app);
    const { key: readKey } = await mintKey(user, false);
    const client = await connect(readKey);
    const v1 = (path: string, query: Record<string, string> = {}, auth = readKey) =>
      request(app).get(`/v1${path}`).query(query).set("Authorization", `Bearer ${auth}`);

    const writeKey = (await mintKey(user, true)).key;
    await request(app)
      .post("/v1/transactions")
      .set("Authorization", `Bearer ${writeKey}`)
      .send(txBody)
      .expect(201);

    const accounts = await v1("/accounts");
    expect((await call(client, "list_accounts")).structuredContent).toEqual({
      accounts: accounts.body.accounts ?? accounts.body
    });
    const categories = await v1("/categories");
    expect((await call(client, "list_categories")).structuredContent).toEqual({
      categories: categories.body.categories ?? categories.body
    });

    const filter = { type: "expense", dateFrom: "2024-03-01", dateTo: "2024-03-10" };
    const query = JSON.stringify({
      where: {
        and: [
          { field: "date", op: ">=", value: "2024-03-01T00:00:00.000Z" },
          { field: "date", op: "<", value: "2024-03-11T00:00:00.000Z" },
          { field: "type", op: "=", value: "expense" }
        ]
      },
      sort: [{ field: "date", direction: "desc" }],
      pagination: { kind: "offset", page: 1, pageSize: 50 }
    });
    const search = await v1("/transactions", { query });
    const mcp = await call(client, "search_transactions", filter);
    const withoutTiming = ({ meta, ...r }: Json) => ({ ...r, meta: { ...meta, executionTime: 0 } });
    expect(withoutTiming(mcp.structuredContent!)).toEqual(withoutTiming(search.body));
    expect(mcp.structuredContent!.data).toHaveLength(1);

    const refused = await request(app)
      .post("/v1/transactions")
      .set("Authorization", `Bearer ${readKey}`)
      .send(txBody);
    const viaMcp = await client.callTool({ name: "create_transaction", arguments: txBody }).catch((e) => e);
    expect(refused.status).toBe(403);
    expect(viaMcp instanceof Error || (viaMcp as McpResult).isError === true).toBe(true);
    expect(await prisma.transaction.count({ where: { userId: user.user.id } })).toBe(1);
  });

  it("rejects pageSize 101", async () => {
    const user = await createAuthedUser(app);
    const client = await connect((await mintKey(user, false)).key);
    const result = await client.callTool({ name: "search_transactions", arguments: { pageSize: 101 } }).catch((e) => e);
    expect(result instanceof Error || (result as McpResult).isError === true).toBe(true);
  });

  it("returns 401 for missing header, web JWT, revoked and expired keys, with a resource_metadata challenge", async () => {
    const user = await createAuthedUser(app);
    const revoked = await mintKey(user, false);
    const expired = await mintKey(user, false);
    await request(app).delete(`/users/me/api-keys/${revoked.id}`).set("Authorization", `Bearer ${user.token}`);
    await prisma.apiKey.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });

    const none = await rawPost({});
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toContain('error="invalid_token"');
    expect(none.headers.get("www-authenticate")).toContain("resource_metadata=");

    for (const token of [user.token, revoked.key, expired.key]) {
      expect((await rawPost({ Authorization: `Bearer ${token}` })).status).toBe(401);
    }
  });

  it("accepts a never-expiring key, issues no session id, and refuses Origin, GET and DELETE", async () => {
    const user = await createAuthedUser(app);
    const { key } = await mintKey(user, false, "never");
    const auth = { Authorization: `Bearer ${key}` };

    const good = await rawPost(auth);
    expect(good.status).toBe(200);
    expect(good.headers.get("mcp-session-id")).toBeNull();

    expect((await rawPost({ ...auth, Origin: "https://evil.example" })).status).toBe(403);
    for (const method of ["GET", "DELETE"]) {
      const response = await fetch(`${baseUrl}/mcp`, { method, headers: auth });
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
    }
  });

  it("logs exactly one audit line per write, without the token or amount", async () => {
    const user = await createAuthedUser(app);
    const { key, id: keyId } = await mintKey(user, true);
    const client = await connect(key);
    const spy = vi.spyOn(process.stdout, "write");

    await call(client, "create_transaction", { ...txBody, amount: "987.65" });
    const lines = spy.mock.calls.map(([chunk]) => String(chunk)).filter((line) => line.includes('"audit":true'));
    spy.mockRestore();

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(keyId);
    expect(lines[0]).toContain("mcp.create_transaction");
    expect(lines[0]).not.toContain(key);
    expect(lines[0]).not.toContain("987.65");
  });
});
