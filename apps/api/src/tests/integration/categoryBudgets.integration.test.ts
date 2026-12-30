import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { addLocalDays, localDateOf, startOfLocalDay } from "@flowledger/shared";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { confirmed } from "../helpers/confirmed.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker (see docs/development/testing.md). Rates are fixed so the two figures under comparison cannot drift.
const rates = vi.hoisted(() => ({ missing: new Set<string>() }));
vi.mock("../../modules/currencies/services/read.service.js", async (importOriginal) => {
  const perMxn: Record<string, number> = { MXN: 1, USD: 20, EUR: 22.3333, GBP: 25 };
  const getExchangeRate = async (from: string, to: string) => {
    const { HttpError } = await import("../../utils/httpError.js");
    if (from !== to && (rates.missing.has(from) || rates.missing.has(to))) {
      throw new HttpError(502, `Exchange rate is unavailable for ${from}`);
    }
    return perMxn[from]! / perMxn[to]!;
  };
  return {
    ...(await importOriginal<object>()),
    getExchangeRate,
    getDisplayRate: (from: string, to: string) =>
      getExchangeRate(from, to).then((rate) => ({ rate, stale: false, asOf: null }), () => null)
  };
});

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];
let server: Server;

// UTC+14 and UTC-11: the local month differs from the UTC month for many hours around each boundary.
const PARTIAL = "Partial figure: amounts without an exchange rate are not included.";
const ZONES = ["Pacific/Kiritimati", "Pacific/Pago_Pago", "America/Mexico_City"];

/** First instant of the current local month in `zone`, shifted by `ms`; `next` picks the following month. */
function monthEdge(zone: string, ms = 0, next = false) {
  const today = localDateOf(new Date(), zone);
  let first = { y: today.y, m: today.m, d: 1 };
  if (next) first = { ...addLocalDays(first, 32), d: 1 };
  return new Date(startOfLocalDay(first, zone).getTime() + ms).toISOString();
}

/** The `dateFrom`/`dateTo` a user would pick in the report for the current local month. */
function monthRange(zone: string) {
  const { y, m } = localDateOf(new Date(), zone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return { dateFrom: `${y}-${pad(m)}-01`, dateTo: `${y}-${pad(m)}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}` };
}

async function actor() {
  const { token, user } = await createAuthedUser(app);
  await prisma.user.update({ where: { id: user.id }, data: { preferredCurrency: "MXN" } });
  const auth = { Authorization: `Bearer ${token}` };

  const account = async (currency: string) =>
    (await request(app).post("/accounts").set(auth).send({ name: currency, type: "checking", currency })).body.account.id as string;
  const category = async (name: string, type = "expense") =>
    (await request(app).post("/categories").set(auth).send({ name, type })).body.category.id as string;
  const tx = async (body: Record<string, unknown>) => {
    const res = await request(app).post("/transactions").set(auth).send({ name: "tx", type: "expense", date: new Date().toISOString(), ...body });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.transaction.id as string;
  };
  const setBudget = (id: string, monthlyBudget: string | null) =>
    request(app).put(`/categories/${id}`).set(auth).send({ monthlyBudget });
  const budgets = async (timeZone = "UTC") => {
    const res = await request(app).get("/categories/budgets").query({ timeZone }).set(auth);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as {
      month: string;
      currency: string;
      budgets: { categoryId: string; limit: string; currency: string; spent: string; remaining: string; percent: number; partial: boolean; note?: string }[];
      total: null | { currency: string; limit: string; spent: string; remaining: string; partial: boolean; note?: string };
    };
  };
  const budgetOf = async (id: string, timeZone = "UTC") => (await budgets(timeZone)).budgets.find((b) => b.categoryId === id);
  const reportTotal = async (id: string, timeZone = "UTC", currency = "MXN") => {
    const res = await request(app).get("/reports/by-category").query({ ...monthRange(timeZone), timeZone, currency }).set(auth);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body.expenseCategories as { categoryId: string; netExpenseTotal: number }[])
      .find((row) => row.categoryId === id)?.netExpenseTotal ?? 0;
  };
  return { token, user, auth, account, category, tx, setBudget, budgets, budgetOf, reportTotal };
}

describe("category monthly budgets (real Postgres)", () => {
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

  it("spent equals the category report with refunds, several currencies and card transfers", async () => {
    const a = await actor();
    const food = await a.category("Food");
    const salary = await a.category("Salary", "income");
    const [mxn, usd, eur] = [await a.account("MXN"), await a.account("USD"), await a.account("EUR")];
    await a.tx({ amount: "1000", accountId: mxn, categoryId: food });
    await a.tx({ amount: "10.55", accountId: usd, categoryId: food });
    await a.tx({ amount: "7.77", accountId: eur, categoryId: food });
    await a.tx({ amount: "3.33", accountId: eur, categoryId: food });
    await a.tx({ type: "income", amount: "400", accountId: mxn, categoryId: salary, expenseOffsetCategoryId: food });
    await a.tx({ type: "income", amount: "1.01", accountId: usd, categoryId: salary, expenseOffsetCategoryId: food });
    await a.tx({ type: "income", amount: "9999", accountId: mxn, categoryId: salary });
    expect((await a.setBudget(food, "5000")).status).toBe(200);

    expect((await a.budgets()).currency).toBe("MXN");
    const budget = await a.budgetOf(food);
    const reported = await a.reportTotal(food);
    expect(reported).toBeGreaterThan(0);
    expect(budget).toMatchObject({ currency: "MXN", limit: "5000", partial: false });
    expect(Number(budget!.spent)).toBe(reported);
    expect(Number(budget!.remaining)).toBeCloseTo(5000 - reported, 2);
  });

  it("can go negative from reimbursements alone, exactly as the report does", async () => {
    const a = await actor();
    const food = await a.category("Food");
    const salary = await a.category("Salary", "income");
    const mxn = await a.account("MXN");
    await a.tx({ type: "income", amount: "50", accountId: mxn, categoryId: salary, expenseOffsetCategoryId: food });
    await a.setBudget(food, "100");

    expect(await a.budgetOf(food)).toMatchObject({ spent: "-50", remaining: "150" });
    expect(await a.reportTotal(food)).toBe(-50);
  });

  it("over the limit: negative remaining and more than 100 percent", async () => {
    const a = await actor();
    const food = await a.category("Food");
    await a.tx({ amount: "250", accountId: await a.account("MXN"), categoryId: food });
    await a.setBudget(food, "200");

    expect(await a.budgetOf(food)).toMatchObject({ spent: "250", remaining: "-50", percent: 125 });
  });

  it("deducts an accepted share from the payer and counts nothing for a participant without their own record, as the report does", async () => {
    const a = await actor();
    const b = await actor();
    const foodA = await a.category("Food");
    const foodB = await b.category("Food");
    const txId = await a.tx({ amount: "900", accountId: await a.account("MXN"), categoryId: foodA });
    const shared = await request(app).put(`/transactions/${txId}`).set(a.auth).send({
      sharedExpense: { enabled: true, title: "Dinner", participants: [{ userId: b.user.id, share: "300" }] }
    });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    const share = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: b.user.id, sharedExpense: { transactionId: txId } } });
    expect((await request(app).post(`/shared-expenses/${share.sharedExpenseId}/accept`).set(b.auth)).status).toBe(200);
    await a.setBudget(foodA, "1000");
    await b.setBudget(foodB, "1000");

    expect(Number((await a.budgetOf(foodA))!.spent)).toBe(await a.reportTotal(foodA));
    expect((await a.budgetOf(foodA))!.spent).toBe("600");
    expect(Number((await b.budgetOf(foodB))!.spent)).toBe(await b.reportTotal(foodB));
    expect((await b.budgetOf(foodB))!.spent).toBe("0");
  });

  it.each(ZONES)("uses the local month boundaries of %s, as the report does", async (zone) => {
    const a = await actor();
    const food = await a.category("Food");
    const mxn = await a.account("MXN");
    await a.tx({ amount: "1", accountId: mxn, categoryId: food, date: monthEdge(zone, -1) });
    await a.tx({ amount: "10", accountId: mxn, categoryId: food, date: monthEdge(zone) });
    await a.tx({ amount: "100", accountId: mxn, categoryId: food, date: monthEdge(zone, -1, true) });
    await a.tx({ amount: "1000", accountId: mxn, categoryId: food, date: monthEdge(zone, 0, true) });
    await a.setBudget(food, "500");

    expect((await a.budgetOf(food, zone))!.spent).toBe("110");
    expect(await a.reportTotal(food, zone)).toBe(110);
    const { y, m } = localDateOf(new Date(), zone);
    expect((await a.budgets(zone)).month).toBe(`${y}-${String(m).padStart(2, "0")}`);
  });

  it("falls back to the profile time zone", async () => {
    const a = await actor();
    const zone = "Pacific/Kiritimati";
    await prisma.user.update({ where: { id: a.user.id }, data: { timeZone: zone } });
    const food = await a.category("Food");
    await a.tx({ amount: "10", accountId: await a.account("MXN"), categoryId: food, date: monthEdge(zone) });
    await a.setBudget(food, "500");

    const res = await request(app).get("/categories/budgets").set(a.auth);
    expect(res.body.budgets[0].spent).toBe("10");
  });

  it("labels a figure partial when a rate is missing and still returns the others; mixed currencies give no total", async () => {
    const a = await actor();
    const food = await a.category("Food");
    const fun = await a.category("Fun");
    const [mxn, gbp] = [await a.account("MXN"), await a.account("GBP")];
    await a.tx({ amount: "100", accountId: mxn, categoryId: food });
    await a.tx({ amount: "8", accountId: gbp, categoryId: food });
    await a.tx({ amount: "30", accountId: mxn, categoryId: fun });
    await a.setBudget(food, "1000");
    await a.setBudget(fun, "500");

    rates.missing.add("GBP");
    try {
      expect(await a.budgetOf(food)).toMatchObject({ spent: "100", partial: true, note: PARTIAL });
      expect(await a.budgetOf(fun)).toMatchObject({ spent: "30", partial: false });
      expect(await a.budgetOf(fun)).not.toHaveProperty("note");
      expect((await a.budgets()).total).toEqual({ currency: "MXN", limit: "1500", spent: "130", remaining: "1370", percent: 8.66, partial: true, note: PARTIAL });
    } finally {
      rates.missing.clear();
    }
    expect((await a.budgets()).total).toMatchObject({ spent: "330", partial: false });

    await prisma.user.update({ where: { id: a.user.id }, data: { preferredCurrency: "USD" } });
    await a.setBudget(fun, "25");
    const mixed = await a.budgets();
    expect(mixed.total).toBeNull();
    expect((await a.budgetOf(food))!.currency).toBe("MXN");
    expect(await a.budgetOf(fun)).toMatchObject({ currency: "USD", spent: "1.5" });
    expect(Number((await a.budgetOf(fun))!.spent)).toBe(await a.reportTotal(fun, "UTC", "USD"));
  });

  it("rejects a zero, negative or over-precise limit, and income or group categories; null clears", async () => {
    const a = await actor();
    const food = await a.category("Food");
    const salary = await a.category("Salary", "income");
    const group = (await request(app).post("/groups").set(a.auth).send({ name: "Trip" })).body.group.id as string;
    const groupCategory = (await request(app).post("/categories").set(a.auth).send({ name: "G", type: "expense" })).body.category.id as string;
    await prisma.category.update({ where: { id: groupCategory }, data: { groupId: group } });

    for (const bad of ["0", "-5", "1.234"]) expect((await a.setBudget(food, bad)).status, bad).toBe(400);
    expect((await a.setBudget(salary, "10")).status).toBe(400);
    expect((await a.setBudget(groupCategory, "10")).status).toBe(400);
    expect((await a.budgets()).budgets).toEqual([]);
    expect((await a.budgets()).total).toBeNull();

    await a.setBudget(food, "10");
    expect((await a.budgets()).budgets).toHaveLength(1);
    expect((await a.setBudget(food, null)).status).toBe(200);
    expect((await a.budgets()).budgets).toEqual([]);
  });

  it("leaves out archived and no-longer-expense categories without erasing the limit; deleting removes it", async () => {
    const a = await actor();
    const food = await a.category("Food");
    await a.setBudget(food, "10");

    await request(app).post(`/categories/${food}/archive`).set(a.auth);
    expect((await a.budgets()).budgets).toEqual([]);
    expect((await a.setBudget(food, "20")).status).toBe(400);
    await request(app).post(`/categories/${food}/restore`).set(a.auth);
    expect((await a.budgetOf(food))!.limit).toBe("10");

    await request(app).put(`/categories/${food}`).set(a.auth).send({ type: "income" });
    expect((await a.budgets()).budgets).toEqual([]);
    await request(app).put(`/categories/${food}`).set(a.auth).send({ type: "expense" });
    expect((await a.budgetOf(food))!.limit).toBe("10");

    expect((await request(app).delete(`/categories/${food}`).set(a.auth)).status).toBe(204);
    expect((await a.budgets()).budgets).toEqual([]);
    expect(await prisma.categoryUser.count({ where: { categoryId: food } })).toBe(0);
  });

  it("returns amounts as exact decimal strings, however large or small", async () => {
    const a = await actor();
    const food = await a.category("Food");
    await a.tx({ amount: "12345678901234567.89", accountId: await a.account("MXN"), categoryId: food });
    await a.setBudget(food, "12345678901234567.90");
    expect(await a.budgetOf(food)).toMatchObject({ limit: "12345678901234567.9", spent: "12345678901234567.89", remaining: "0.01" });

    const sats = await a.category("Sats");
    await prisma.user.update({ where: { id: a.user.id }, data: { preferredCurrency: "BTC" } });
    await a.setBudget(sats, "0.00000001");
    expect(await a.budgetOf(sats)).toMatchObject({ limit: "0.00000001", spent: "0", remaining: "0.00000001" });
  });

  it("isolates users and serves the same figures on /v1 and MCP; a read key cannot set a limit", async () => {
    const a = await actor();
    const b = await actor();
    const food = await a.category("Food");
    await a.tx({ amount: "5", accountId: await a.account("MXN"), categoryId: food });
    await a.setBudget(food, "10");

    expect((await b.setBudget(food, "99")).status).toBe(404);
    expect((await b.budgets()).budgets).toEqual([]);

    const key = (await request(app).post("/users/me/api-keys").set(a.auth).send({ name: "k", allowWrite: false, lifetime: "1m" })).body.key as string;
    const readAuth = { Authorization: `Bearer ${key}` };
    const internal = await a.budgets();
    expect((await request(app).get("/v1/categories/budgets").query({ timeZone: "UTC" }).set(readAuth)).body).toEqual(internal);
    expect((await request(app).put(`/v1/categories/${food}`).set(readAuth).send({ monthlyBudget: "99" })).status).toBe(403);

    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${loopbackOrigin(server)}/mcp`), { requestInit: { headers: readAuth } })
    );
    const result = await client.callTool({ name: "list_budgets", arguments: { timeZone: "UTC" } });
    expect(result.structuredContent).toEqual(internal);
    await client.close();
    expect((await a.budgetOf(food))!.limit).toBe("10");
  });

  // MXN 3000 paid by `a`, MXN 1000 each owed by `b` and `c`.
  async function dinner(date = new Date().toISOString()) {
    const [a, b, c] = [await actor(), await actor(), await actor()];
    const food = await a.category("Food");
    const salary = await a.category("Salary", "income");
    const mxn = await a.account("MXN");
    const txId = await a.tx({ amount: "3000", accountId: mxn, categoryId: food, date });
    await a.setBudget(food, "5000");
    const edit = (participants: { userId?: string; manualName?: string; share: string }[], extra: object = {}) =>
      confirmed((confirm) =>
        request(app).put(`/transactions/${txId}`).set(a.auth).send({ ...extra, confirm, sharedExpense: { enabled: true, title: "Dinner", participants } })
      );
    expect((await edit([{ userId: b.user.id, share: "1000" }, { userId: c.user.id, share: "1000" }])).status).toBe(200);

    const share = (who: typeof b) =>
      prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: who.user.id, sharedExpense: { transactionId: txId } } });
    const respond = async (who: typeof b, action: "accept" | "reject") => {
      const res = await request(app).post(`/shared-expenses/${(await share(who)).sharedExpenseId}/${action}`).set(who.auth);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    };
    // Budget, category report (both modes) and summary for the current month, which must agree.
    const figures = async (expected: number, gross = 3000) => {
      const query = { ...monthRange("UTC"), timeZone: "UTC", currency: "MXN" };
      const get = async (path: string, extra: object = {}) =>
        (await request(app).get(`/reports/${path}`).query({ ...query, ...extra }).set(a.auth)).body;
      expect(Number((await a.budgetOf(food))?.spent)).toBe(expected);
      expect(await a.reportTotal(food)).toBe(expected);
      const grossRows = (await get("by-category", { amountMode: "gross" })).expenseCategories;
      expect(grossRows[0]?.grossExpenseTotal ?? 0).toBe(gross);
      expect((await get("summary")).summary).toMatchObject({ totalGrossExpenses: gross, totalNetExpenses: expected, totalNetIncome: 0 });
      const month = (await get("monthly-cashflow")).cashflow.at(-1);
      expect(month?.netExpenses ?? 0).toBe(expected);
      expect(month?.netIncome ?? 0).toBe(0);
    };
    const settle = async (who: typeof b, amount: string, offsetCategoryId?: string) => {
      const payerCategory = await who.category("Paid");
      const requested = await request(app).post(`/debts/${(await share(who)).id}/settlement-request`).set(who.auth)
        .send({ amount, accountId: await who.account("MXN"), categoryId: payerCategory });
      expect(requested.status, JSON.stringify(requested.body)).toBe(201);
      const requestId = (await prisma.settlementRequest.findFirstOrThrow({ where: { debtorUserId: who.user.id, status: "pending" } })).id;
      const approved = await request(app).post(`/settlements/${requestId}/approve`).set(a.auth)
        .send({ accountId: mxn, categoryId: salary, ...(offsetCategoryId ? { expenseOffsetCategoryId: offsetCategoryId } : {}) });
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      return { requestId, payerCategory };
    };
    const summary = async (extra: object = {}) =>
      (await request(app).get("/reports/summary").query({ ...monthRange("UTC"), timeZone: "UTC", ...extra }).set(a.auth)).body;
    const cashflow = async (extra: object = {}) =>
      (await request(app).get("/reports/monthly-cashflow").query({ ...monthRange("UTC"), timeZone: "UTC", ...extra }).set(a.auth)).body;
    return { a, b, c, food, salary, mxn, txId, edit, share, respond, figures, settle, summary, cashflow };
  }

  it("deducts each share only once its participant accepts", async () => {
    const d = await dinner();
    await d.figures(3000);
    await d.respond(d.b, "accept");
    await d.figures(2000);
    await d.respond(d.c, "reject");
    await d.figures(2000);
    // Edits: lowering an accepted share keeps it accepted; raising proposes it again.
    await d.edit([{ userId: d.b.user.id, share: "400" }, { userId: d.c.user.id, share: "1000" }]);
    await d.figures(2600);
    await d.edit([{ userId: d.b.user.id, share: "1200" }, { userId: d.c.user.id, share: "900" }]);
    await d.figures(3000);
    await d.respond(d.b, "accept");
    await d.respond(d.c, "accept");
    await d.figures(900);
    // A refund recorded by hand still counts on top of the shares.
    await d.a.tx({ type: "income", amount: "100", accountId: d.mxn, categoryId: d.salary, expenseOffsetCategoryId: d.food });
    await d.figures(800);
  });

  // Net expense of a user over all categories, and net income.
  const net = async (who: Awaited<ReturnType<typeof actor>>) => {
    const { summary } = (await request(app).get("/reports/summary").query({ ...monthRange("UTC"), timeZone: "UTC", currency: "MXN" }).set(who.auth)).body;
    return [summary.totalNetExpenses, summary.totalNetIncome];
  };
  const reverse = async (d: Awaited<ReturnType<typeof dinner>>, requestId: string, removePayer: boolean) => {
    const requested = await request(app).post(`/settlements/${requestId}/reversal`).set(d.a.auth).send({ removeMyTransaction: removePayer });
    expect(requested.status, JSON.stringify(requested.body)).toBe(201);
    const reversal = await prisma.settlementReversal.findFirstOrThrow({ where: { settlementRequestId: requestId } });
    const approved = await request(app).post(`/settlement-reversals/${reversal.id}/approve`).set(d.b.auth).send({ removeMyTransaction: false });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
  };
  const unshare = async (d: Awaited<ReturnType<typeof dinner>>) =>
    expect((await confirmed((confirm) => request(app).put(`/transactions/${d.txId}`).set(d.a.auth).send({ sharedExpense: { enabled: false }, confirm }))).status).toBe(200);
  const balances = async (who: Awaited<ReturnType<typeof actor>>) =>
    ((await request(app).get("/accounts").set(who.auth)).body.accounts as { id: string; currentBalance: unknown }[])
      .map((account) => [account.id, account.currentBalance]);

  it("never counts settlement money, whether paid in parts, settled directly or reversed", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    await d.respond(d.c, "accept");
    await d.figures(1000);
    const paid = await d.settle(d.b, "400", d.food);
    await d.figures(1000);
    expect(await net(d.b)).toEqual([1000, 0]);
    await d.settle(d.b, "600");
    await d.settle(d.c, "400");
    const direct = await request(app).post(`/debts/${(await d.share(d.c)).id}/settle`).set(d.a.auth);
    expect(direct.status, JSON.stringify(direct.body)).toBe(200);
    await d.figures(1000);
    expect(await net(d.b)).toEqual([1000, 0]);
    expect(await d.b.reportTotal(paid.payerCategory)).toBe(0);
    await reverse(d, paid.requestId, false);
    await d.figures(1000);
    expect(await net(d.b)).toEqual([1000, 0]);
  });

  it("counts the share once after a reversal that keeps both records and a second payment", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    const paid = await d.settle(d.b, "1000", d.food);
    await reverse(d, paid.requestId, false);
    await d.settle(d.b, "1000");
    await d.figures(2000);
    expect(await net(d.b)).toEqual([1000, 0]);
    const { summary } = await d.summary();
    expect(summary).toMatchObject({ totalGrossIncome: 0, totalNetIncome: 0 });
  });

  it("deducts once after unsharing a reversed, paid expense and sharing it again", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    const paid = await d.settle(d.b, "1000", d.food);
    await reverse(d, paid.requestId, false);
    await unshare(d);
    await d.figures(3000);
    // Sharing again up to the accepted amount restores the cancelled share without asking them to accept again.
    expect((await d.edit([{ userId: d.b.user.id, share: "1000" }])).status).toBe(200);
    await d.figures(2000);
  });

  it("keeps the payer's figures after a reversal that removed their record and sharing off", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    const paid = await d.settle(d.b, "1000", d.food);
    await reverse(d, paid.requestId, true);
    await unshare(d);
    await d.figures(3000);
    expect(await net(d.b)).toEqual([0, 0]);
  });

  it("keeps the mark when a paid expense is unshared", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    await d.settle(d.b, "400");
    await unshare(d);
    await d.figures(3000);
    expect(await net(d.b)).toEqual([0, 0]);
    expect(await prisma.transaction.count({ where: { userId: { in: [d.a.user.id, d.b.user.id] }, isSettlement: true } })).toBe(2);
  });

  it("keeps the mark when a paid expense is deleted", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    await d.settle(d.b, "1000");
    expect((await confirmed((confirm) => request(app).delete(`/transactions/${d.txId}`).query(confirm ? { confirm } : {}).set(d.a.auth))).status).toBe(204);
    expect(await net(d.a)).toEqual([0, 0]);
    expect(await net(d.b)).toEqual([0, 0]);
    expect(await prisma.transaction.count({ where: { userId: { in: [d.a.user.id, d.b.user.id] }, isSettlement: true } })).toBe(2);
  });

  it("locks the mark on a settlement record and refuses to share it", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    const { requestId } = await d.settle(d.b, "1000");
    const income = (await prisma.settlementRequest.findUniqueOrThrow({ where: { id: requestId } })).creditorTransactionId!;
    expect((await request(app).get(`/transactions/${income}`).set(d.a.auth)).body.transaction)
      .toMatchObject({ isSettlement: true, settlementMarkLocked: true });
    expect((await request(app).put(`/transactions/${income}`).set(d.a.auth).send({ isSettlement: false })).status).toBe(400);
    const share = await request(app).put(`/transactions/${income}`).set(d.a.auth)
      .send({ sharedExpense: { enabled: true, title: "No", participants: [{ manualName: "x", share: "1" }] } });
    expect(share.status, JSON.stringify(share.body)).toBe(400);
  });

  it("lets the owner mark and unmark a manual payment without moving any balance", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    expect((await request(app).post(`/debts/${(await d.share(d.b)).id}/settle`).set(d.a.auth)).status).toBe(200);
    const txId = await d.a.tx({ type: "income", amount: "1000", accountId: d.mxn, categoryId: d.salary });
    expect((await d.summary()).summary.totalNetIncome).toBe(1000);
    const before = await balances(d.a);
    const mark = (isSettlement: boolean) => request(app).put(`/transactions/${txId}`).set(d.a.auth).send({ isSettlement });
    expect((await mark(true)).status).toBe(200);
    await d.figures(2000);
    expect(await balances(d.a)).toEqual(before);
    const list = await request(app).get("/transactions").set(d.a.auth);
    expect(list.body.data.map((row: { id: string }) => row.id)).toContain(txId);
    expect((await request(app).get("/transactions/summary").set(d.a.auth)).body.income).toBe(0);
    expect((await mark(false)).status).toBe(200);
    expect((await d.summary()).summary.totalNetIncome).toBe(1000);
    // A shared record cannot be marked.
    expect((await request(app).put(`/transactions/${d.txId}`).set(d.a.auth).send({ isSettlement: true })).status).toBe(400);
  });

  it("deducts a manual participant's share at once, in the month and currency of the expense", async () => {
    const d = await dinner();
    await d.edit([{ manualName: "Cash friend", share: "1000" }]);
    await d.figures(2000);

    const lastMonth = monthEdge("UTC", -1);
    await d.edit([{ manualName: "Cash friend", share: "1000" }], { date: lastMonth });
    expect((await d.a.budgetOf(d.food))!.spent).toBe("0");

    const usd = await d.a.tx({ amount: "10", accountId: await d.a.account("USD"), categoryId: d.food });
    const shared = await request(app).put(`/transactions/${usd}`).set(d.a.auth)
      .send({ sharedExpense: { enabled: true, title: "Taxi", participants: [{ manualName: "Cash friend", share: "4" }] } });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    expect((await d.a.budgetOf(d.food))!.spent).toBe("120");
    expect(await d.a.reportTotal(d.food)).toBe(120);
    rates.missing.add("USD");
    try {
      expect(await d.a.budgetOf(d.food)).toMatchObject({ spent: null, partial: true });
    } finally {
      rates.missing.clear();
    }
  });

  it("serves the net figure on /v1 and MCP and never shows one user's shares to another", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    const key = (await request(app).post("/users/me/api-keys").set(d.a.auth).send({ name: "k", allowWrite: false, lifetime: "1m" })).body.key as string;
    const readAuth = { Authorization: `Bearer ${key}` };
    expect((await request(app).get("/v1/categories/budgets").query({ timeZone: "UTC" }).set(readAuth)).body.budgets[0].spent).toBe("2000");
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${loopbackOrigin(server)}/mcp`), { requestInit: { headers: readAuth } }));
    const result = await client.callTool({ name: "list_budgets", arguments: { timeZone: "UTC" } });
    expect(result.structuredContent).toMatchObject({ budgets: [{ spent: "2000" }] });
    await client.close();
    expect((await request(app).get("/reports/summary").set(d.b.auth)).body.summary).toMatchObject({ totalGrossExpenses: 0, totalNetExpenses: 1000, totalExpenseReimbursements: -1000 });
  });

  it("deducts the restated share after the expense's currency changes, and says partial without a rate", async () => {
    const d = await dinner();
    const usd = await d.a.account("USD");
    const txId = await d.a.tx({ amount: "200", accountId: usd, categoryId: d.food });
    const shared = await request(app).put(`/transactions/${txId}`).set(d.a.auth)
      .send({ sharedExpense: { enabled: true, title: "Trip", participants: [{ manualName: "Cash friend", share: "50" }] } });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    const { id } = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: txId } } });
    /** A currency change restates the shares in the same edit. */
    const move = async (share: string, body: object) => {
      const changed = await request(app).put(`/transactions/${txId}`).set(d.a.auth)
        .send({ ...body, sharedExpense: { enabled: true, title: "Trip", participants: [{ id, manualName: "Cash friend", share }] } });
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    };
    await move("1000", { executionCurrency: "MXN", amount: "3600", accountId: d.mxn, accountAmount: "3600" });
    expect(await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id } })).toMatchObject({ currency: "MXN" });

    // 3000 dinner plus 3600 less the 1000 share.
    expect((await d.a.budgetOf(d.food))!.spent).toBe("5600");
    expect((await d.summary({ currency: "MXN" })).summary.totalNetExpenses).toBe(5600);
    expect((await d.cashflow({ currency: "MXN" })).cashflow.at(-1).netExpenses).toBe(5600);

    // A share saved before currency changes restated them: still in USD on a MXN expense.
    await prisma.sharedExpenseParticipant.update({ where: { id }, data: { currency: "USD", shareAmount: "50" } });
    rates.missing.add("USD");
    try {
      expect(await d.a.budgetOf(d.food)).toMatchObject({ spent: "6600", partial: true, note: PARTIAL });
      for (const body of [await d.summary({ currency: "MXN" }), await d.cashflow({ currency: "MXN" })]) {
        expect(body.partial).toBe(true);
      }
    } finally {
      rates.missing.clear();
    }
  });

  it("is unaffected by a withdrawn request, handles a batch approval and drops the deduction with a deleted expense", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    await d.respond(d.c, "accept");
    const ask = async (who: typeof d.b) => {
      const res = await request(app).post(`/debts/${(await d.share(who)).id}/settlement-request`).set(who.auth)
        .send({ amount: "1000", accountId: await who.account("MXN"), categoryId: await who.category(`Paid ${Math.random()}`) });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return (await prisma.settlementRequest.findFirstOrThrow({ where: { debtorUserId: who.user.id, status: "pending" } })).id;
    };
    const withdrawn = await ask(d.b);
    expect((await request(app).post(`/settlements/${withdrawn}/withdraw`).set(d.b.auth)).status).toBe(200);
    await d.figures(1000);

    const ids = [await ask(d.b), await ask(d.c)];
    const batch = await request(app).post("/settlements/approve/batch").set(d.a.auth).send({
      approvals: ids.map((requestId) => ({ settlementRequestId: requestId, accountId: d.mxn, categoryId: d.salary, expenseOffsetCategoryId: d.food }))
    });
    expect(batch.body.results?.map((r: { status: string }) => r.status), JSON.stringify(batch.body)).toEqual(["approved", "approved"]);
    await d.figures(1000);

    expect((await confirmed((confirm) => request(app).delete(`/transactions/${d.txId}`).query(confirm ? { confirm } : {}).set(d.a.auth))).status).toBe(204);
    // No expense and no share left, and the settlement incomes stay out.
    expect((await d.a.budgetOf(d.food))!.spent).toBe("0");
    expect(await net(d.a)).toEqual([0, 0]);
  });

  it("deducts only the filtered group's shares", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    const group = (await request(app).post("/groups").set(d.a.auth).send({ name: "Trip" })).body.group.id as string;
    const category = await d.a.category("Group food");
    await prisma.category.update({ where: { id: category }, data: { groupId: group } });
    const txId = await d.a.tx({ amount: "300", accountId: d.mxn, categoryId: category, groupId: group });
    const shared = await request(app).put(`/transactions/${txId}`).set(d.a.auth)
      .send({ sharedExpense: { enabled: true, title: "Hotel", participants: [{ manualName: "Cash friend", share: "100" }] } });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);

    expect((await d.summary({ groupId: group })).summary).toMatchObject({ totalGrossExpenses: 300, totalNetExpenses: 200 });
    expect((await d.cashflow({ groupId: group })).cashflow.at(-1)).toMatchObject({ netExpenses: 200 });
    expect((await d.summary()).summary.totalNetExpenses).toBe(2200);
  });

  // A shared income, plain (salary split) or a refund offsetting the shared expense's category, accepted by `b`.
  async function sharedIncome(refund: boolean) {
    const d = await dinner();
    await d.edit([{ manualName: "Nobody", share: "1" }]);
    await d.a.account("MXN");
    expect((await confirmed((confirm) => request(app).put(`/transactions/${d.txId}`).set(d.a.auth).send({ sharedExpense: { enabled: false }, amount: "4000", accountAmount: "4000", confirm }))).status).toBe(200);
    const income = await d.a.tx({ type: "income", amount: "1000", accountId: d.mxn, categoryId: d.salary, ...(refund ? { expenseOffsetCategoryId: d.food } : {}) });
    const shared = await request(app).put(`/transactions/${income}`).set(d.a.auth)
      .send({ sharedExpense: { enabled: true, title: "Split", participants: [{ userId: d.b.user.id, share: "500" }] } });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: income } } });
    expect((await request(app).post(`/shared-expenses/${row.sharedExpenseId}/accept`).set(d.b.auth)).status).toBe(200);
    return d;
  }

  it("splits shared plain income between the two incomes", async () => {
    const d = await sharedIncome(false);
    expect(await net(d.a)).toEqual([4000, 500]);
    expect(await net(d.b)).toEqual([0, 500]);
    expect((await d.cashflow()).cashflow.at(-1)).toMatchObject({ netExpenses: 4000, netIncome: 500 });
  });

  it("splits a shared refund as a smaller expense on both sides, never as income", async () => {
    const d = await sharedIncome(true);
    expect(await net(d.a)).toEqual([3500, 0]);
    expect(await net(d.b)).toEqual([-500, 0]);
    expect((await d.a.budgetOf(d.food))!.spent).toBe("3500");
    expect(await d.a.reportTotal(d.food)).toBe(3500);
    expect((await d.cashflow()).cashflow.at(-1)).toMatchObject({ netExpenses: 3500, netIncome: 0 });
  });

  it("lists a shared refund's accepted share among the records on both sides", async () => {
    const d = await sharedIncome(true);
    const records = async (who: typeof d.a, categoryId?: string) =>
      (await request(app).get("/reports/category-records").query({ ...monthRange("UTC"), timeZone: "UTC", currency: "MXN", categoryId }).set(who.auth)).body;

    // The payer keeps 500 of the 1000 refund: the participant's half is added back.
    const mine = await records(d.a, d.food);
    expect(mine.total).toBe("3500");
    expect(mine.lines.map((line: { subtotal: string }) => line.subtotal)).toEqual(["4000", "-1000", "500", "0"]);
    const theirs = await records(d.b);
    expect(theirs.lines[3]).toMatchObject({ key: "ownShares", subtotal: "-500", count: 1 });
  });

  it("cuts the records at the month boundary of the requested time zone", async () => {
    const a = await actor();
    const zone = "Pacific/Kiritimati";
    const food = await a.category("Food");
    const mxn = await a.account("MXN");
    await a.tx({ amount: "1", accountId: mxn, categoryId: food, date: monthEdge(zone, -1) });
    await a.tx({ amount: "10", accountId: mxn, categoryId: food, date: monthEdge(zone) });

    const res = await request(app).get("/reports/category-records")
      .query({ ...monthRange(zone), timeZone: zone, currency: "MXN", categoryId: food }).set(a.auth);

    expect(res.body.total).toBe("10");
    expect(res.body.lines[0].count).toBe(1);
  });

  it("keeps a settlement received on a card in card credits, not in income", async () => {
    const d = await dinner();
    const card = (await request(app).post("/accounts").set(d.a.auth).send({ name: "Visa", type: "credit_card", currency: "MXN" })).body.account.id as string;
    await d.a.tx({ type: "income", amount: "700", accountId: card, creditCardKind: "payment", isSettlement: true });
    expect((await d.summary()).summary).toMatchObject({ totalGrossIncome: 0, creditCardCredits: { payments: "700", total: "700" } });
  });

  it("gives a participant no income from shared card income", async () => {
    const d = await dinner();
    const card = (await request(app).post("/accounts").set(d.a.auth).send({ name: "Visa", type: "credit_card", currency: "MXN" })).body.account.id as string;
    const income = await d.a.tx({ type: "income", amount: "900", accountId: card, creditCardKind: "cashback" });
    const shared = await request(app).put(`/transactions/${income}`).set(d.a.auth)
      .send({ sharedExpense: { enabled: true, title: "Cashback", participants: [{ userId: d.b.user.id, share: "300" }] } });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: income } } });
    expect((await request(app).post(`/shared-expenses/${row.sharedExpenseId}/accept`).set(d.b.auth)).status).toBe(200);
    expect(await net(d.b)).toEqual([0, 0]);
  });

  it("leaves marked records out of a Group's totals and of the savings rate", async () => {
    const d = await dinner();
    const group = (await request(app).post("/groups").set(d.a.auth).send({ name: "Trip" })).body.group.id as string;
    const category = (await request(app).post(`/groups/${group}/categories`).set(d.a.auth).send({ name: "Hotel", type: "expense" })).body.category.id as string;
    await d.a.tx({ amount: "300", accountId: d.mxn, categoryId: category, groupId: group });
    await d.a.tx({ amount: "50", accountId: d.mxn, categoryId: category, groupId: group, isSettlement: true });
    expect((await request(app).get(`/groups/${group}`).set(d.a.auth)).body.group.summary).toMatchObject({ totalExpenses: 300 });

    const lastMonth = monthEdge("UTC", -86_400_000);
    await d.a.tx({ type: "income", amount: "1000", accountId: d.mxn, categoryId: d.salary, date: lastMonth });
    await d.a.tx({ type: "income", amount: "5000", accountId: d.mxn, categoryId: d.salary, date: lastMonth, isSettlement: true });
    await d.a.tx({ amount: "400", accountId: d.mxn, categoryId: d.food, date: lastMonth });
    const overview = (await request(app).get("/reports/financial-overview").query({ timeZone: "UTC" }).set(d.a.auth)).body;
    expect(overview.savingsRate, JSON.stringify(overview)).toMatchObject({ netIncome: 1000, netExpenses: 400 });
  });

  it("never leaves a record both shared and marked when both are requested at once", async () => {
    const d = await dinner();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const id = await d.a.tx({ amount: "10", accountId: d.mxn, categoryId: d.food });
      await Promise.all([
        request(app).put(`/transactions/${id}`).set(d.a.auth).send({ isSettlement: true }),
        request(app).post("/shared-expenses").set(d.a.auth).send({ title: "Race", transactionId: id, participants: [{ participantName: "x", shareAmount: "1" }] })
      ]);
      const row = await prisma.transaction.findUniqueOrThrow({ where: { id }, include: { sharedExpense: true } });
      expect(row.isSettlement && Boolean(row.sharedExpense)).toBe(false);
    }
  });

  it("prorates an accepted share to the amount the payer's account was charged", async () => {
    const d = await dinner();
    await d.a.account("MXN");
    const usd = await d.a.tx({ amount: "100", executionCurrency: "USD", accountId: d.mxn, accountAmount: "1700", categoryId: d.food });
    const shared = await request(app).put(`/transactions/${usd}`).set(d.a.auth)
      .send({ sharedExpense: { enabled: true, title: "Hotel", participants: [{ userId: d.b.user.id, share: "25" }] } });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    const before = await net(d.a);
    const reimbursed = async () => Number((await d.cashflow()).cashflow.at(-1).expenseReimbursements);
    const reimbursedBefore = await reimbursed();
    const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: usd } } });
    expect((await request(app).post(`/shared-expenses/${row.sharedExpenseId}/accept`).set(d.b.auth)).status).toBe(200);
    // 25% of the MXN 1,700 charged, not USD 25 at today's rate.
    expect(before[0] - (await net(d.a))[0]).toBe(425);
    expect((await reimbursed()) - reimbursedBefore).toBe(425);
  });

  it("files a share under any category the participant can use, changes it later and hides it from everyone else", async () => {
    const d = await dinner();
    const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: d.txId }, userId: d.b.user.id } });
    const group = (await request(app).post("/groups").set(d.b.auth).send({ name: "Flat" })).body.group.id as string;
    const category = async (path: string, body: object, auth = d.b.auth) => (await request(app).post(path).set(auth).send(body)).body.category.id as string;
    const mine = await category("/categories", { name: "My food", type: "expense" });
    const grouped = await category(`/groups/${group}/categories`, { name: "Meals", type: "expense" });
    const wrongType = await category("/categories", { name: "Pay", type: "income" });
    const answer = (categoryId: string | null) =>
      request(app).post(`/shared-expenses/${row.sharedExpenseId}/accept`).set(d.b.auth).send({ participantId: row.id, categoryId });
    const stored = async () => (await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { id: row.id }, select: { categoryId: true } })).categoryId;

    for (const refused of [d.food, wrongType]) expect((await answer(refused)).status).toBe(400);
    expect((await answer(mine)).status).toBe(200);
    expect(await stored()).toBe(mine);
    expect((await answer(grouped)).status).toBe(200);
    expect(await stored()).toBe(grouped);

    const own = await request(app).get(`/shared-expenses/${row.sharedExpenseId}`).set(d.b.auth);
    expect(JSON.stringify(own.body)).toContain(grouped);
    for (const path of [`/shared-expenses/${row.sharedExpenseId}`, "/shared-expenses", "/debts", `/transactions/${d.txId}`]) {
      expect(JSON.stringify((await request(app).get(path).set(d.a.auth)).body), path).not.toContain(grouped);
    }
    const budgets = (await request(app).get("/categories/budgets").query({ timeZone: "UTC" }).set(d.b.auth)).body;
    expect(budgets.groupSpending, JSON.stringify(budgets)).toEqual([
      expect.objectContaining({ categoryId: grouped, groupName: "Flat", name: "Meals" })
    ]);

    expect((await answer(null)).status).toBe(200);
    expect(await stored()).toBeNull();
  });

  it("refuses to mark a shared record as a settlement", async () => {
    const d = await dinner();
    const res = await request(app).put(`/transactions/${d.txId}`).set(d.a.auth).send({ isSettlement: true });
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect((await prisma.transaction.findUniqueOrThrow({ where: { id: d.txId } })).isSettlement).toBe(false);
  });

  it("tells a participant outside the Group that a share is a refund's, without the owner's category id", async () => {
    const d = await sharedIncome(true);
    for (const path of ["/shared-expenses", "/debts"]) {
      const body = JSON.stringify((await request(app).get(path).set(d.b.auth)).body);
      expect(body, path).toContain('"isRefund":true');
      expect(body, path).not.toContain(d.food);
    }
  });

  // `b` files the dinner share under a Group category of a Group `a` owns, or one of their own.
  async function groupShare() {
    const d = await dinner();
    const group = (await request(app).post("/groups").set(d.a.auth).send({ name: "Flat" })).body.group.id as string;
    await request(app).post(`/groups/${group}/members`).set(d.a.auth).send({ userId: d.b.user.id }).expect(201);
    const meals = (await request(app).post(`/groups/${group}/categories`).set(d.a.auth).send({ name: "Meals", type: "expense" })).body.category.id as string;
    const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: d.txId }, userId: d.b.user.id } });
    const accept = (body: object = {}) =>
      request(app).post(`/shared-expenses/${row.sharedExpenseId}/accept`).set(d.b.auth).send({ participantId: row.id, ...body }).expect(200);
    const spending = async () =>
      (await request(app).get("/categories/budgets").query({ timeZone: "UTC" }).set(d.b.auth)).body.groupSpending;
    return { ...d, group, meals, row, accept, spending };
  }

  it("keeps a Group line whose only amount has no exchange rate, marked incomplete", async () => {
    const d = await groupShare();
    await d.accept({ categoryId: d.meals });
    await prisma.user.update({ where: { id: d.b.user.id }, data: { preferredCurrency: "EUR" } });
    rates.missing.add("EUR");
    try {
      expect(await d.spending()).toEqual([expect.objectContaining({ categoryId: d.meals, spent: null, partial: true })]);
    } finally {
      rates.missing.delete("EUR");
    }
  });

  it("shows a former member their amount without the Group's current names", async () => {
    const d = await groupShare();
    await d.accept({ categoryId: d.meals });
    await request(app).delete(`/groups/${d.group}/members/${d.b.user.id}`).set(d.a.auth).expect(204);
    const lines = await d.spending();
    expect(lines).toEqual([expect.objectContaining({ name: "Former group", groupName: "", spent: "1000" })]);
    expect(JSON.stringify(lines)).not.toMatch(/Flat|Meals/);
  });

  it("keeps the earlier category when a raised share is accepted again without one", async () => {
    const d = await groupShare();
    await d.accept({ categoryId: d.meals });
    expect((await d.edit([{ userId: d.b.user.id, share: "1200" }, { userId: d.c.user.id, share: "1000" }])).status).toBe(200);
    await d.accept();
    const stored = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { id: d.row.id }, select: { categoryId: true, acceptance: true } });
    expect(stored).toEqual({ categoryId: d.meals, acceptance: "accepted" });
  });

  it("offers the earlier category again on a raised share and clears it when the record turns into income", async () => {
    const d = await groupShare();
    await d.accept({ categoryId: d.meals });
    expect((await d.edit([{ userId: d.b.user.id, share: "1200" }, { userId: d.c.user.id, share: "1000" }])).status).toBe(200);
    const awaiting = (await request(app).get("/debts").set(d.b.auth)).body.awaitingAcceptance;
    expect(awaiting).toEqual([expect.objectContaining({ id: d.row.id, categoryId: d.meals })]);
    expect(JSON.stringify((await request(app).get("/debts").set(d.a.auth)).body)).not.toContain(d.meals);

    const turned = await request(app).put(`/transactions/${d.txId}`).set(d.a.auth).send({ type: "income", categoryId: d.salary });
    expect(turned.status, JSON.stringify(turned.body)).toBe(200);
    const stored = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { id: d.row.id }, select: { categoryId: true } });
    expect(stored.categoryId).toBeNull();
  });

  it("explains a category with records whose four lines add up to the report's net figure", async () => {
    const d = await dinner();
    await d.respond(d.b, "accept");
    const usd = await d.a.account("USD");
    await d.a.tx({ amount: "10.01", executionCurrency: "USD", accountId: usd, categoryId: d.food });
    await d.a.tx({ type: "income", amount: "50", accountId: d.mxn, categoryId: d.salary, expenseOffsetCategoryId: d.food });
    const query = { ...monthRange("UTC"), timeZone: "UTC", currency: "MXN" };
    const records = async (who: typeof d.a, extra: object = {}) => {
      const res = await request(app).get("/reports/category-records").query({ ...query, ...extra }).set(who.auth);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body as { total: string; lines: { key: string; subtotal: string; count: number; rows: Record<string, unknown>[] }[] };
    };

    const mine = await records(d.a, { categoryId: d.food });
    expect(mine.lines.map((line) => [line.key, line.count])).toEqual([["expenses", 2], ["refunds", 1], ["othersShares", 1], ["ownShares", 0]]);
    expect(Number(mine.total)).toBe(await d.a.reportTotal(d.food));
    expect(mine.lines.reduce((sum, line) => sum + Number(line.subtotal), 0)).toBeCloseTo(Number(mine.total), 8);
    expect(mine.lines[0]!.rows.find((row) => row.currency === "USD")).toMatchObject({ amount: "10.01", counted: expect.any(String) });

    const paged = await records(d.a, { categoryId: d.food, limit: 1 });
    expect([paged.lines[0]!.rows.length, paged.lines[0]!.count, paged.lines[0]!.subtotal]).toEqual([1, 2, mine.lines[0]!.subtotal]);

    // The participant sees their own share, filed nowhere yet, and nothing of the payer's records or categories.
    const theirs = await records(d.b);
    expect(theirs.lines[3]).toMatchObject({ key: "ownShares", count: 1, subtotal: "1000" });
    expect(JSON.stringify(theirs)).not.toContain(d.food);
    expect(JSON.stringify(theirs)).not.toContain(d.txId);
    expect((await records(d.b, { categoryId: d.food })).total).toBe("0");
  });
});
