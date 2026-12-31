import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { localDateOf, startOfLocalDay } from "@flowledger/shared";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { confirmed } from "../helpers/confirmed.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker (see docs/development/testing.md). One USD is 20 MXN.
const rates = vi.hoisted(() => ({ missing: new Set<string>() }));
vi.mock("../../modules/currencies/services/read.service.js", async (importOriginal) => {
  const perMxn: Record<string, number> = { MXN: 1, USD: 20 };
  const getExchangeRate = async (from: string, to: string) => perMxn[from]! / perMxn[to]!;
  return {
    ...(await importOriginal<object>()),
    getExchangeRate,
    getDisplayRate: async (from: string, to: string) =>
      rates.missing.has(from) ? null : { rate: await getExchangeRate(from, to), stale: false, asOf: null }
  };
});

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];
let server: Server;

const monthOfNow = () => new Date().toISOString().slice(0, 7);

/** An instant `ms` from the start of the current local month in `zone`. */
function monthStart(zone: string, ms = 0) {
  const { y, m } = localDateOf(new Date(), zone);
  return new Date(startOfLocalDay({ y, m, d: 1 }, zone).getTime() + ms).toISOString();
}

async function actor(name: string) {
  const { token, user } = await createAuthedUser(app, { name });
  await prisma.user.update({ where: { id: user.id }, data: { preferredCurrency: "MXN" } });
  const auth = { Authorization: `Bearer ${token}` };
  const account = (await request(app).post("/accounts").set(auth).send({ name: "Cash", type: "checking", currency: "MXN" })).body.account.id as string;
  const tx = async (body: Record<string, unknown>) => {
    const res = await request(app).post("/transactions").set(auth)
      .send({ name: "tx", type: "expense", date: new Date().toISOString(), accountId: account, ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.transaction.id as string;
  };
  const budgets = (groupId: string) => request(app).get("/categories/budgets").query({ groupId, timeZone: "UTC" }).set(auth);
  const setBudget = (categoryId: string, monthlyBudget: string | null, monthlyBudgetCurrency = "MXN") =>
    request(app).put(`/categories/${categoryId}`).set(auth).send({ monthlyBudget, monthlyBudgetCurrency });
  return { token, user, auth, account, tx, budgets, setBudget };
}

/** A group of `admin` and `member` with two budgetable expense categories, one unbudgeted and one income category. */
async function setup(currency: string | null = "MXN") {
  const admin = await actor("Admin Person");
  const member = await actor("Member Person");
  const created = await request(app).post("/groups").set(admin.auth).send({ name: "Home", ...(currency ? { currency } : {}) });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const groupId = created.body.group.id as string;
  expect((await request(app).post(`/groups/${groupId}/members`).set(admin.auth).send({ userId: member.user.id })).status).toBe(201);
  const category = async (name: string, type = "expense") =>
    (await request(app).post(`/groups/${groupId}/categories`).set(admin.auth).send({ name, type })).body.category.id as string;
  return {
    admin,
    member,
    groupId,
    food: await category("Food"),
    rent: await category("Rent"),
    fun: await category("Fun"),
    salary: await category("Repaid", "income")
  };
}

describe("group category budgets (real Postgres)", () => {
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

  it("sums the category limits and keeps unbudgeted spending on its own line", async () => {
    const g = await setup();
    expect((await g.admin.setBudget(g.food, "5000")).status).toBe(200);
    expect((await g.admin.setBudget(g.rent, "3000")).status).toBe(200);
    await g.admin.tx({ amount: "4000", categoryId: g.food, groupId: g.groupId });
    await g.member.tx({ amount: "1000", categoryId: g.rent, groupId: g.groupId });
    await g.member.tx({ amount: "200", categoryId: g.fun, groupId: g.groupId });
    await g.member.tx({ amount: "50", groupId: g.groupId });

    const body = (await g.member.budgets(g.groupId)).body;

    expect(body).toMatchObject({
      month: monthOfNow(),
      currency: "MXN",
      total: { limit: "8000", spent: "5000", remaining: "3000", percent: 62.5, partial: false },
      unbudgeted: { spent: "250", partial: false },
      spending: { spent: "5250", partial: false },
      pending: []
    });
    const personal = await request(app).get("/categories/budgets").query({ timeZone: "UTC" }).set(g.member.auth);
    expect(personal.body.budgets).toEqual([]);
  });

  it("counts gross expenses minus refunds, a shared and settled expense exactly once", async () => {
    const g = await setup();
    await g.admin.setBudget(g.food, "5000");
    const shared = await g.admin.tx({ amount: "3000", categoryId: g.food, groupId: g.groupId });
    await g.member.tx({ amount: "500", categoryId: g.food, groupId: g.groupId });
    await g.admin.tx({ type: "income", amount: "100", categoryId: g.salary, expenseOffsetCategoryId: g.food, groupId: g.groupId });
    const expected = async () => expect((await g.member.budgets(g.groupId)).body.budgets[0].spent).toBe("3400");
    await expected();

    const edited = await request(app).put(`/transactions/${shared}`).set(g.admin.auth)
      .send({ sharedExpense: { enabled: true, title: "Dinner", participants: [{ userId: g.member.user.id, share: "1000" }] } });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    const share = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: shared } } });
    expect((await request(app).post(`/shared-expenses/${share.sharedExpenseId}/accept`).set(g.member.auth)).status).toBe(200);
    await expected();

    const requested = await request(app).post(`/debts/${share.id}/settlement-request`).set(g.member.auth)
      .send({ amount: "1000", accountId: g.member.account, categoryId: g.fun });
    expect(requested.status, JSON.stringify(requested.body)).toBe(201);
    const settlement = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: share.id } });
    const approved = await request(app).post(`/settlements/${settlement.id}/approve`).set(g.admin.auth)
      .send({ accountId: g.admin.account, categoryId: g.salary, expenseOffsetCategoryId: g.rent });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    await expected();
    expect((await g.member.budgets(g.groupId)).body.unbudgeted.spent).toBe("0");
  });

  it("never converts a limit after a currency change and says the total is incomplete", async () => {
    const g = await setup();
    await g.admin.setBudget(g.food, "5000");
    await g.admin.setBudget(g.rent, "3000");
    await g.admin.tx({ amount: "400", categoryId: g.food, groupId: g.groupId });
    const setCurrency = (currency: string) => request(app).put(`/groups/${g.groupId}`).set(g.admin.auth).send({ currency });

    expect((await setCurrency("usd")).body.group.currency).toBe("USD");
    let body = (await g.member.budgets(g.groupId)).body;
    expect(body).toMatchObject({ currency: "USD", budgets: [], total: null, unbudgeted: { spent: "20" } });
    expect(body.pending).toEqual([
      { categoryId: g.food, name: "Food", limit: "5000", currency: "MXN" },
      { categoryId: g.rent, name: "Rent", limit: "3000", currency: "MXN" }
    ]);

    expect((await g.admin.setBudget(g.rent, "100")).status).toBe(409);
    await g.admin.setBudget(g.rent, "100", "USD");
    body = (await g.member.budgets(g.groupId)).body;
    expect(body.total).toMatchObject({ limit: "100", partial: true });
    expect(body.total.note).toContain("another currency");

    await setCurrency("MXN");
    body = (await g.member.budgets(g.groupId)).body;
    expect(body.budgets.map((budget: { limit: string }) => budget.limit)).toEqual(["5000"]);
    const stored = await prisma.transaction.findMany({ where: { groupId: g.groupId } });
    expect(stored.map((row) => [row.amount.toFixed(), row.executionCurrency])).toEqual([["400", "MXN"]]);
  });

  it("lets only admins set a limit or the currency, and hides the group from outsiders and ex-members", async () => {
    const g = await setup(null);
    const outsider = await actor("Outside Person");

    expect((await g.admin.setBudget(g.food, "10")).status).toBe(400);
    expect((await g.member.budgets(g.groupId)).body).toMatchObject({ currency: null, budgets: [], total: null, unbudgeted: null });
    expect((await request(app).put(`/groups/${g.groupId}`).set(g.member.auth).send({ currency: "USD" })).status).toBe(404);
    await request(app).put(`/groups/${g.groupId}`).set(g.admin.auth).send({ currency: "MXN" });
    expect((await g.member.setBudget(g.food, "10")).status).toBe(404);
    expect((await outsider.setBudget(g.food, "10")).status).toBe(404);
    expect((await g.admin.setBudget(g.salary, "10")).status).toBe(400);
    expect((await g.admin.setBudget(g.food, "10")).status).toBe(200);
    expect((await outsider.budgets(g.groupId)).status).toBe(404);

    const own = await g.member.tx({ amount: "5", categoryId: g.food, groupId: g.groupId });
    expect((await request(app).delete(`/groups/${g.groupId}/members/${g.member.user.id}`).set(g.admin.auth)).status).toBe(204);
    expect((await g.member.budgets(g.groupId)).status).toBe(404);
    const record = await request(app).get(`/transactions/${own}`).set(g.member.auth);
    expect(JSON.stringify(record.body)).not.toContain("groupBudget");
    expect(record.body.transaction.category).not.toHaveProperty("monthlyBudget");
  });

  it("returns a member only sums, the same on REST, /v1 and MCP", async () => {
    const g = await setup();
    await g.admin.setBudget(g.food, "5000");
    const date = new Date().toISOString();
    const txId = await g.admin.tx({ name: "Secret anniversary", notes: "Private note", amount: "700", categoryId: g.food, groupId: g.groupId, date });
    const key = (await request(app).post("/users/me/api-keys").set(g.member.auth).send({ name: "k", allowWrite: false, lifetime: "1m" })).body.key as string;
    const readAuth = { Authorization: `Bearer ${key}` };

    const rest = (await g.member.budgets(g.groupId)).body;
    const v1 = (await request(app).get("/v1/categories/budgets").query({ groupId: g.groupId, timeZone: "UTC" }).set(readAuth)).body;
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${loopbackOrigin(server)}/mcp`), { requestInit: { headers: readAuth } })
    );
    const mcp = await client.callTool({ name: "list_budgets", arguments: { groupId: g.groupId, timeZone: "UTC" } });
    await client.close();

    expect(rest.budgets[0].spent).toBe("700");
    expect(v1).toEqual(rest);
    expect(mcp.structuredContent).toEqual(rest);
    const secrets = ["Secret anniversary", "Private note", txId, date.slice(0, 10), g.admin.user.id, g.admin.user.username, "Admin Person"];
    for (const response of [rest, v1, mcp]) {
      for (const secret of secrets) expect(JSON.stringify(response)).not.toContain(secret);
    }
  });

  const spent = async (who: Awaited<ReturnType<typeof actor>>, groupId: string) => {
    const body = (await who.budgets(groupId)).body;
    return { budget: body.budgets[0]?.spent as string, all: body.spending.spent as string };
  };

  it("gives members in different zones the same month, the earliest admin's", async () => {
    const g = await setup();
    const zone = "Pacific/Kiritimati";
    await prisma.user.update({ where: { id: g.admin.user.id }, data: { timeZone: zone } });
    await prisma.user.update({ where: { id: g.member.user.id }, data: { timeZone: "Pacific/Pago_Pago" } });
    await g.admin.setBudget(g.food, "5000");
    await g.admin.tx({ amount: "1", categoryId: g.food, groupId: g.groupId, date: monthStart(zone, -1) });
    await g.admin.tx({ amount: "20", categoryId: g.food, groupId: g.groupId, date: monthStart(zone) });

    const asked = (who: typeof g.member, timeZone: string) =>
      request(app).get("/categories/budgets").query({ groupId: g.groupId, timeZone }).set(who.auth);
    const mine = (await asked(g.member, "Pacific/Pago_Pago")).body;

    expect(mine).toMatchObject({ timeZone: zone });
    expect(mine.budgets[0].spent).toBe("20");
    expect((await asked(g.admin, "UTC")).body).toEqual(mine);
  });

  it("moves to the next admin's zone when the admin who gave it leaves", async () => {
    const g = await setup();
    await prisma.user.update({ where: { id: g.admin.user.id }, data: { timeZone: "Pacific/Kiritimati" } });
    await prisma.user.update({ where: { id: g.member.user.id }, data: { timeZone: "Pacific/Pago_Pago" } });
    const promoted = await request(app).patch(`/groups/${g.groupId}/members/${g.member.user.id}`).set(g.admin.auth).send({ role: "admin" });
    expect(promoted.status, JSON.stringify(promoted.body)).toBe(200);
    expect((await g.member.budgets(g.groupId)).body.timeZone).toBe("Pacific/Kiritimati");

    expect((await request(app).delete(`/groups/${g.groupId}/members/${g.admin.user.id}`).set(g.admin.auth)).status).toBe(204);

    expect((await g.member.budgets(g.groupId)).body.timeZone).toBe("Pacific/Pago_Pago");
  });

  it("labels a figure partial when a rate is missing", async () => {
    const g = await setup();
    await g.admin.setBudget(g.food, "5000");
    const usd = (await request(app).post("/accounts").set(g.admin.auth).send({ name: "USD", type: "checking", currency: "USD" })).body.account.id as string;
    await g.admin.tx({ amount: "100", categoryId: g.food, groupId: g.groupId });
    await g.admin.tx({ amount: "5", categoryId: g.food, groupId: g.groupId, accountId: usd });

    rates.missing.add("USD");
    try {
      const body = (await g.member.budgets(g.groupId)).body;
      expect(body.budgets[0]).toMatchObject({ spent: "100", partial: true });
      expect(body.total).toMatchObject({ partial: true });
      expect(JSON.stringify(body)).not.toContain("USD");
    } finally {
      rates.missing.clear();
    }
  });

  it("reads spending with no rate at all as unknown, and no spending as zero", async () => {
    const g = await setup();
    await g.admin.setBudget(g.food, "5000");
    await g.admin.setBudget(g.rent, "3000");
    const usd = (await request(app).post("/accounts").set(g.admin.auth).send({ name: "USD", type: "checking", currency: "USD" })).body.account.id as string;
    await g.admin.tx({ amount: "5", categoryId: g.food, groupId: g.groupId, accountId: usd });

    rates.missing.add("USD");
    try {
      const body = (await g.member.budgets(g.groupId)).body;
      const unknown = { spent: null, remaining: null, percent: null, partial: true };
      expect(body.budgets.map((budget: { name: string }) => budget.name)).toEqual(["Food", "Rent"]);
      expect(body.budgets[0]).toMatchObject(unknown);
      expect(body.budgets[1]).toMatchObject({ spent: "0", remaining: "3000", partial: false });
      expect(body.total).toMatchObject(unknown);
      expect(body.spending).toMatchObject({ spent: null, partial: true });
      expect(body.unbudgeted).toMatchObject({ spent: "0", partial: false });
      const personal = (await request(app).get("/categories/budgets").query({ timeZone: "UTC" }).set(g.admin.auth)).body;
      expect(personal.groupSpending).toEqual([expect.objectContaining({ name: "Food", spent: null, partial: true })]);
    } finally {
      rates.missing.clear();
    }
  });

  it("ignores transfers, hides an archived category's limit and keeps a former member's spending", async () => {
    const g = await setup();
    await g.admin.setBudget(g.food, "5000");
    const own = await g.member.tx({ amount: "30", categoryId: g.food, groupId: g.groupId });
    const other = (await request(app).post("/accounts").set(g.admin.auth).send({ name: "Savings", type: "savings", currency: "MXN" })).body.account.id as string;
    await g.admin.tx({ type: "transfer", amount: "999", transferToAccountId: other });
    expect(await spent(g.admin, g.groupId)).toEqual({ budget: "30", all: "30" });

    expect((await request(app).delete(`/groups/${g.groupId}/members/${g.member.user.id}`).set(g.admin.auth)).status).toBe(204);
    expect(await spent(g.admin, g.groupId)).toEqual({ budget: "30", all: "30" });
    const listed = await request(app).get("/transactions").set(g.member.auth);
    const record = await request(app).get(`/transactions/${own}`).set(g.member.auth);
    expect(record.body.transaction.group).not.toHaveProperty("currency");
    expect(listed.body.data[0].group).not.toHaveProperty("currency");

    expect((await request(app).post(`/categories/${g.food}/archive`).set(g.admin.auth)).status).toBe(200);
    const body = (await g.admin.budgets(g.groupId)).body;
    expect(body).toMatchObject({ budgets: [], total: null, unbudgeted: { spent: "30" } });
  });

  /** A 3000 dinner in Food, of which the member owes 1000 and has accepted it. */
  async function dinner() {
    const g = await setup();
    await g.admin.setBudget(g.food, "5000");
    const txId = await g.admin.tx({ amount: "3000", categoryId: g.food, groupId: g.groupId });
    const edit = (sharedExpense: object) => request(app).put(`/transactions/${txId}`).set(g.admin.auth).send({ sharedExpense });
    expect((await edit({ enabled: true, title: "Dinner", participants: [{ userId: g.member.user.id, share: "1000" }] })).status).toBe(200);
    const share = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: txId } } });
    expect((await request(app).post(`/shared-expenses/${share.sharedExpenseId}/accept`).set(g.member.auth)).status).toBe(200);
    const settle = async () => {
      expect((await request(app).post(`/debts/${share.id}/settlement-request`).set(g.member.auth)
        .send({ amount: "1000", accountId: g.member.account, categoryId: g.fun })).status).toBe(201);
      const { id } = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: share.id } });
      const approved = await request(app).post(`/settlements/${id}/approve`).set(g.admin.auth)
        .send({ accountId: g.admin.account, categoryId: g.salary, expenseOffsetCategoryId: g.food });
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      return id;
    };
    return { ...g, txId, edit, share, settle };
  }
  const once = { budget: "3000", all: "3000" };

  it("counts once after a direct settle", async () => {
    const d = await dinner();
    expect((await request(app).post(`/debts/${d.share.id}/settle`).set(d.admin.auth)).status).toBe(200);
    expect(await spent(d.member, d.groupId)).toEqual(once);
  });

  it("counts once after a settlement is reversed with the money kept", async () => {
    const d = await dinner();
    const id = await d.settle();
    expect((await request(app).post(`/settlements/${id}/reversal`).set(d.admin.auth).send({ removeMyTransaction: false })).status).toBe(201);
    const reversal = await prisma.settlementReversal.findFirstOrThrow({ where: { settlementRequestId: id } });
    expect((await request(app).post(`/settlement-reversals/${reversal.id}/approve`).set(d.member.auth).send({ removeMyTransaction: false })).status).toBe(200);
    expect(await spent(d.member, d.groupId)).toEqual(once);
  });

  it("still counts once after sharing is removed from a settled expense", async () => {
    const d = await dinner();
    await d.settle();
    const off = await confirmed((confirm) =>
      request(app).put(`/transactions/${d.txId}`).set(d.admin.auth).send({ sharedExpense: { enabled: false }, ...(confirm ? { confirm } : {}) })
    );
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    // What was paid stays recorded on the cancelled share.
    expect(await prisma.settlementRequest.count({ where: { sharedExpenseParticipantId: d.share.id } })).toBe(1);
    expect(await spent(d.member, d.groupId)).toEqual(once);
  });

  it("counts a member's charged amount for a foreign purchase and leaves out records marked as settlements", async () => {
    const g = await setup();
    await g.admin.setBudget(g.food, "5000");
    await g.member.tx({ amount: "100", executionCurrency: "USD", accountAmount: "1700", categoryId: g.food, groupId: g.groupId });
    await g.admin.tx({ type: "income", amount: "100", categoryId: g.salary, expenseOffsetCategoryId: g.food, groupId: g.groupId });
    await g.admin.tx({ amount: "400", categoryId: g.food, groupId: g.groupId, isSettlement: true });
    await g.admin.tx({ type: "income", amount: "300", categoryId: g.salary, expenseOffsetCategoryId: g.food, groupId: g.groupId, isSettlement: true });

    expect(await spent(g.admin, g.groupId)).toEqual({ budget: "1600", all: "1600" });
  });

  it("renders a report in the group currency only for exactly one selected group", async () => {
    const usd = await setup("USD");
    const other = await setup("USD");
    const report = async (query: object) =>
      (await request(app).get("/reports/summary").query(query).set(usd.admin.auth)).body.currency as string;

    expect(await report({})).toBe("MXN");
    expect(await report({ groupId: usd.groupId })).toBe("USD");
    expect(await report({ groupId: usd.groupId, currency: "MXN" })).toBe("MXN");
    expect(await report({ groupIds: [usd.groupId, other.groupId] })).toBe("MXN");
    expect(await report({ groupId: other.groupId })).toBe("MXN");
    expect((await request(app).get(`/groups/${usd.groupId}`).set(usd.member.auth)).body.group.summary.currency).toBe("USD");
  });
});
