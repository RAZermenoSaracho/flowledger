import type { Express } from "express";
import { createServer, type Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { TRADE_READ_ONLY_MESSAGE, TRADE_TRANSACTION_TYPES, TRANSACTION_TYPES } from "@flowledger/shared";
import { TransactionType } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker. Trades have no writer yet, so they are inserted directly; every figure is written by hand.
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];
let server: Server;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(async () => {
  await startTestDatabase();
  ({ app } = await import("../../app.js"));
  ({ prisma } = await import("../../db/prisma.js"));
  server = createServer(app).listen(0);
}, 240_000);

afterAll(async () => {
  server?.close();
  await prisma?.$disconnect();
  await stopTestDatabase();
}, 60_000);

/** A broker with 1000 opening cash, one income of 100, one expense of 40 and one trade of each type. Cash: 1000+100-40-401+150-2 = 807. */
async function seed() {
  const { token, user } = await createAuthedUser(app);
  const auth = { Authorization: `Bearer ${token}` };
  const send = async (method: "get" | "post" | "put" | "delete", url: string, body?: object, headers = auth) => {
    const res = await request(app)[method](url).set(headers).send(body);
    return { status: res.status, body: res.body as Json };
  };
  const category = async (type: string) => (await send("post", "/categories", { name: type, type })).body.category.id as string;
  const [spend, earn] = [await category("expense"), await category("income")];
  const account = async (type: string, initialBalance: string) =>
    (await send("post", "/accounts", { name: type, type, currency: "USD", initialBalance })).body.account.id as string;
  const broker = await account("investment", "1000");
  const wallet = await account("crypto", "0");
  const date = "2026-11-05T12:00:00Z";
  for (const [type, amount, categoryId] of [["income", "100", earn], ["expense", "40", spend]]) {
    await send("post", "/transactions", { name: type, type, amount, categoryId, accountId: broker, date, executionCurrency: "USD" });
  }
  const trade = async (type: TransactionType, accountAmount: string | null, extra: Json = {}) =>
    (
      await prisma.transaction.create({
        data: { userId: user.id, name: `a ${type}`, type, amount: "400", accountAmount, accountId: broker, executionCurrency: "USD", date: new Date(date), ...extra }
      })
    ).id;
  const buy = await trade("buy", "401");
  await trade("sell", "150");
  await trade("swap", null);
  await trade("asset_transfer", "2", { transferToAccountId: wallet });
  const stored = async () => JSON.stringify(await prisma.transaction.findMany({ where: { userId: user.id }, orderBy: { id: "asc" } }));
  return { user, send, auth, broker, wallet, buy, spend, stored };
}

const balances = (body: Json) => Object.fromEntries((body.accounts as Json[]).map((row) => [row.type, Number(row.currentBalance)]));

describe("investment trades before anything writes them", () => {
  it("knows exactly the types the database stores", () => {
    expect([...TRANSACTION_TYPES].sort()).toEqual(Object.values(TransactionType).sort());
  });

  it("moves cash through the account balance and its breakdown, and counts as neither income nor expense", async () => {
    const { send, broker } = await seed();

    expect(balances((await send("get", "/accounts")).body)).toEqual({ investment: 807, crypto: 0 });
    const breakdown = (await send("get", `/accounts/${broker}/breakdown?limit=100`)).body;
    const lines = Object.fromEntries((breakdown.lines as Json[]).map((line) => [line.key, line.subtotal]));
    expect(lines).toMatchObject({ moneyIn: "100", moneyOut: "-40", transfersOut: "0", trades: "-253" });
    expect(breakdown).toMatchObject({ total: "807", partial: false });

    expect((await send("get", "/transactions/summary")).body).toMatchObject({ income: 100, expenses: 40, balance: 60, byCurrency: [{ currency: "USD", income: 100, expenses: 40 }] });
    const month = "startDate=2026-11-01&endDate=2026-11-30";
    expect((await send("get", `/reports/summary?${month}`)).body).toMatchObject({ summary: { totalGrossIncome: 100, totalGrossExpenses: 40 }, partial: false });
    const byCategory = (await send("get", `/reports/by-category?${month}`)).body;
    expect(JSON.stringify(byCategory)).not.toContain("400");
    const overview = (await send("get", "/reports/financial-overview")).body;
    expect(JSON.stringify(overview)).not.toContain("400");
    expect((await send("get", "/reports/recurring-expenses")).status).toBe(200);
  });

  it("is listed, filtered and read on web and /v1, and needs no category", async () => {
    const { send, buy } = await seed();

    const key = (await send("post", "/users/me/api-keys", { name: "r", lifetime: "1m" })).body.key as string;

    for (const [prefix, headers] of [["", undefined], ["/v1", { Authorization: `Bearer ${key}` }]] as const) {
      const all = (await send("get", `${prefix}/transactions`, undefined, headers)).body;
      expect((all.data as Json[]).map((row) => row.type).sort()).toEqual([...TRANSACTION_TYPES].filter((type) => type !== "transfer").sort());
      expect((await send("get", `${prefix}/transactions/${buy}`, undefined, headers)).body.transaction).toMatchObject({ type: "buy", accountAmount: "401" });
    }
    const q = (value: object) => `/transactions?query=${encodeURIComponent(JSON.stringify(value))}`;
    const swaps = await send("get", q({ where: { field: "type", op: "=", value: "swap" } }));
    expect((swaps.body.data as Json[]).map((row) => row.type)).toEqual(["swap"]);
    const pending = await send("get", q({ where: { field: "classification", op: "=", value: "needsClassification" } }));
    expect(pending.body.data).toEqual([]);
  });

  it.each(TRADE_TRANSACTION_TYPES)("refuses to create a %s on web and /v1, and to edit, delete or share one", async (type) => {
    const { send, broker, buy, spend, stored } = await seed();
    const key = (await send("post", "/users/me/api-keys", { name: "w", allowWrite: true, lifetime: "1m" })).body.key as string;
    const before = await stored();
    const body = { name: "t", type, amount: "5", accountId: broker, date: "2026-11-06T12:00:00Z", executionCurrency: "USD" };

    for (const [prefix, headers] of [["", undefined], ["/v1", { Authorization: `Bearer ${key}` }]] as const) {
      const refused = [
        await send("post", `${prefix}/transactions`, body, headers),
        await send("put", `${prefix}/transactions/${buy}`, { name: "renamed" }, headers),
        await send("put", `${prefix}/transactions/${buy}`, { type: "expense", categoryId: spend }, headers),
        await send("delete", `${prefix}/transactions/${buy}`, undefined, headers)
      ];
      for (const res of refused) {
        expect(res.status).toBe(400);
        expect(JSON.stringify(res.body)).toContain(TRADE_READ_ONLY_MESSAGE);
      }
    }
    const shared = await send("post", "/shared-expenses", { transactionId: buy, participants: [{ name: "Friend", shareAmount: "1" }] });
    expect(shared.status).toBe(400);
    expect(await stored()).toBe(before);
  });

  it("is read through MCP, which refuses to create, edit or delete one", async () => {
    const { send, broker, buy, stored } = await seed();
    const key = (await send("post", "/users/me/api-keys", { name: "w", allowWrite: true, lifetime: "1m" })).body.key as string;
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${loopbackOrigin(server)}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${key}` } } })
    );
    const call = async (name: string, args: Json) => {
      try {
        return JSON.stringify(await client.callTool({ name, arguments: args }));
      } catch (error) {
        return `isError ${String(error)}`;
      }
    };
    const before = await stored();

    expect(await call("search_transactions", { type: "buy" })).toContain("a buy");
    expect(await call("get_transaction", { id: buy })).toContain("a buy");
    for (const answer of [
      await call("create_transaction", { name: "t", type: "buy", amount: "5", accountId: broker, date: "2026-11-06T12:00:00Z" }),
      await call("update_transaction", { id: buy, name: "renamed" }),
      await call("delete_transaction", { id: buy })
    ]) {
      expect(answer).toContain("isError");
      expect(answer).toContain(TRADE_READ_ONLY_MESSAGE);
    }
    expect(await stored()).toBe(before);
    await client.close();
  });
});
