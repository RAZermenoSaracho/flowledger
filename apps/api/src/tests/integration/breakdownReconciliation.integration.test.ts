import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { confirmed } from "../helpers/confirmed.js";
import { correctionActor, tenShares, type CorrectionActor } from "../helpers/tenShares.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker. Expected figures are written by hand from the seeded records, never derived from the response.
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));
vi.mock("../../modules/currencies/services/read.service.js", async (importOriginal) => {
  const getExchangeRate = async (from: string, to: string) => (from === to ? 1 : 1.1549);
  return {
    ...(await importOriginal<object>()),
    getExchangeRate,
    getDisplayRate: async (from: string, to: string) => ({ rate: await getExchangeRate(from, to), stale: false, asOf: null })
  };
});
vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

let app: Express;

beforeAll(async () => {
  await startTestDatabase();
  ({ app } = await import("../../app.js"));
}, 240_000);

afterAll(async () => {
  await (await import("../../db/prisma.js")).prisma.$disconnect();
  await stopTestDatabase();
});

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const now = new Date();
const day = (date: Date) => date.toISOString().slice(0, 10);
const month = {
  dateFrom: day(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))),
  dateTo: day(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))),
  timeZone: "UTC"
};

const get = async (actor: CorrectionActor, url: string, query: object = {}) => {
  const res = await actor.as(request(app).get(url)).query(query);
  expect(res.status, `${url} ${JSON.stringify(res.body)}`).toBe(200);
  return res.body as Json;
};

/** One breakdown's expected content: its total and, for each line with anything in it, subtotal and exact signed rows. */
type Listed = [subtotal: string, rows: string[]];
type Expected = { total: string } & { [key in "expenses" | "income" | "refunds" | "incomeRefunds" | "othersShares" | "ownShares" | "otherMembers"]?: Listed };

/** Opens one breakdown and compares every subtotal, row and sign with `expected`. */
async function check(actor: CorrectionActor, label: string, query: object, { total, ...lines }: Expected) {
  const body = await get(actor, "/reports/category-records", { ...query, limit: 10000 });
  const actual = Object.fromEntries(
    (body.lines as Json[])
      .filter((line) => line.count !== 0 && !(line.count === null && line.subtotal === "0"))
      .map((line) => [line.key, [line.subtotal, (line.rows as Json[]).map((row) => `${row.summed} ${row.from}`).sort()]])
  );
  const sorted = Object.fromEntries(Object.entries(lines as Record<string, Listed>).map(([key, [subtotal, rows]]) => [key, [subtotal, [...rows].sort()]]));
  expect({ total: body.total, ...actual }, label).toEqual({ total, ...sorted });

  // What is left after rounding each shown subtotal is at most half a cent per line.
  expect(Math.abs(Number(body.rounding)), label).toBeLessThanOrEqual(0.005 * body.lines.length);
  for (const line of body.lines as Json[]) {
    expect(Math.abs(Number(line.rounding)), label).toBeLessThanOrEqual(0.005 * Math.max(1, (line.currencies as Json[]).length));
  }
  return body;
}

/** The displayed figures of the budget and report pages, as `name → amount` in cents. */
async function displayed(actor: CorrectionActor, groupId: string) {
  const cents = (value: string | number | null) => Number(value).toFixed(2);
  const rows = (list: Json[], key: string) => Object.fromEntries(list.map((row) => [row.categoryId, cents(row[key])]));
  const personal = await get(actor, "/categories/budgets", { timeZone: "UTC" });
  const group = await get(actor, "/categories/budgets", { groupId });
  const report = async (amountMode: string) => {
    const body = await get(actor, "/reports/by-category", { ...month, amountMode });
    return { expense: rows(body.expenseCategories, "displayTotal"), income: rows(body.incomeCategories, "displayTotal") };
  };
  return {
    budgets: rows(personal.budgets, "spent"),
    groupSpending: rows(personal.groupSpending, "spent"),
    groupBudgets: rows(group.budgets, "spent"),
    outside: group.unbudgeted && cents(group.unbudgeted.spent),
    all: group.spending && cents(group.spending.spent),
    net: await report("net"),
    gross: await report("gross")
  };
}

const report = (categoryId: string, amountMode = "net", recordType = "expense") => ({ ...month, categoryId, amountMode, recordType });

describe("every breakdown adds up to the figure it explains", () => {
  it("with ten shares, foreign amounts, refunds, settlements, a removed member and a removed original", async () => {
    const t = await tenShares(app, now.toISOString());
    const ok = async (req: request.Test, body: object) => {
      const res = await req.send(body);
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      return res.body as Json;
    };
    const post = (actor: CorrectionActor, body: object) =>
      ok(actor.as(request(app).post("/transactions")), { name: "x", type: "expense", date: now.toISOString(), accountId: actor.accountId, ...body });
    const { groupId, owner } = t;
    const spend = t.groupCategory.expense;
    const earn = t.groupCategory.income;
    await ok(owner.as(request(app).put(`/groups/${groupId}`)), { currency: "USD" });
    const extra = (await ok(owner.as(request(app).post(`/groups/${groupId}/categories`)), { name: "Extra", type: "expense" })).category.id as string;
    // EUR 1.05 at 1.1549 is 1.21, while the three rows converted one by one would make 1.20.
    for (let n = 0; n < 3; n += 1) await post(owner, { amount: "0.35", executionCurrency: "EUR", accountId: undefined, categoryId: spend, groupId });
    await post(owner, { type: "income", amount: "50", expenseOffsetCategoryId: spend, categoryId: earn, groupId });
    await post(owner, { type: "income", amount: "80", categoryId: earn, groupId });
    await post(owner, { amount: "30", categoryId: extra, groupId });
    await post(owner, { amount: "20", categoryId: owner.expense });
    for (const categoryId of [owner.expense, spend]) {
      await ok(owner.as(request(app).put(`/categories/${categoryId}`)), { monthlyBudget: "100", monthlyBudgetCurrency: "USD" });
    }
    // One who has only accepted, one who paid in full, and one who spends and is then removed from the group.
    const [accepted, gone, paid] = [t.people[3]!, t.people[4]!, t.people[7]!];
    await post(accepted, { amount: "7", categoryId: spend, groupId });
    await post(gone, { amount: "9", categoryId: spend, groupId });
    expect((await owner.as(request(app).delete(`/groups/${groupId}/members/${gone.user.id}`))).status).toBeLessThan(300);

    const eur = ["0.35 EUR", "0.35 EUR", "0.35 EUR"];
    const mine: [string, string[]] = ["11001.21", ["11000 USD", ...eur]];
    const refund: [string, string[]] = ["-50", ["-50 USD"]];
    const shares: [string, string[]] = ["-7000", Array(7).fill("-1000 USD")];

    expect(await displayed(owner, groupId)).toEqual({
      budgets: { [owner.expense]: "20.00" },
      groupSpending: { [spend]: "3951.21", [extra]: "30.00" },
      groupBudgets: { [spend]: "10967.21" },
      outside: "30.00",
      all: "10997.21",
      net: { expense: { [owner.expense]: "20.00", [spend]: "3951.21", [extra]: "30.00" }, income: { [earn]: "80.00" } },
      gross: { expense: { [owner.expense]: "20.00", [spend]: "11001.21", [extra]: "30.00" }, income: { [earn]: "130.00" } }
    });
    // A corrected opening balance is history of the account, never income or expense.
    const before = await displayed(owner, groupId);
    await ok(owner.as(request(app).put(`/accounts/${owner.accountId}`)), { initialBalance: "500" });
    expect(await displayed(owner, groupId)).toEqual(before);
    await check(owner, "own budget", report(owner.expense), { total: "20", expenses: ["20", ["20 USD"]] });
    const net = await check(owner, "net group category", report(spend), {
      total: "3951.21",
      expenses: mine,
      refunds: refund,
      othersShares: shares
    });
    expect(net.lines[0].currencies).toEqual([
      expect.objectContaining({ currency: "EUR", amount: "1.05", converted: "1.21", rate: "1.1549" }),
      expect.objectContaining({ currency: "USD", amount: "11000", converted: "11000" })
    ]);
    await check(owner, "gross group category", report(spend, "gross"), { total: "11001.21", expenses: mine });
    await check(owner, "extra", report(extra), { total: "30", expenses: ["30", ["30 USD"]] });
    const income = await check(owner, "net income", report(earn, "net", "income"), {
      total: "80",
      income: ["130", ["50 USD", "80 USD"]],
      incomeRefunds: ["-50", ["-50 USD"]]
    });
    // Money received for shares is listed as left out, never counted.
    expect(income.settlements.rows.map((row: Json) => row.amount).sort()).toEqual(["1000", "1000", "400"]);
    await check(owner, "gross income", report(earn, "gross", "income"), { total: "130", income: ["130", ["50 USD", "80 USD"]] });
    await check(owner, "group category", { categoryId: spend, scope: "group" }, {
      total: "10967.21",
      expenses: mine,
      refunds: refund,
      otherMembers: ["16", []]
    });
    await check(owner, "outside limits", { groupId, scope: "group", outsideBudgets: "true" }, { total: "30", expenses: ["30", ["30 USD"]] });
    const all = await check(owner, "all group spending", { groupId, scope: "group" }, {
      total: "10997.21",
      expenses: ["11031.21", ["11000 USD", "30 USD", ...eur]],
      refunds: refund,
      otherMembers: ["16", []]
    });
    // Other members' records are one amount: no rows, names, categories or currencies.
    expect((all.lines as Json[]).at(-1)).toEqual({ key: "otherMembers", subtotal: "16", partial: false, rounding: "0", count: null, currencies: [], rows: [] });

    await check(accepted, "accepted member", report(spend), { total: "7", expenses: ["7", ["7 USD"]] });
    // A share counts in the category its participant chose; with none chosen it is Uncategorized.
    const uncategorized = { ...month, amountMode: "net" };
    await check(accepted, "accepted share", uncategorized, { total: "1000", ownShares: ["1000", ["1000 USD"]] });
    await check(accepted, "accepted member, group", { categoryId: spend, scope: "group" }, {
      total: "10967.21",
      expenses: ["7", ["7 USD"]],
      otherMembers: ["10960.21", []]
    });
    // Only the viewer's own currencies date prices: another member's EUR gives no hint.
    expect(await get(accepted, "/reports/category-records", { categoryId: spend, scope: "group" })).not.toHaveProperty("pricesAsOf");
    await check(paid, "paid share", uncategorized, { total: "1000", ownShares: ["1000", ["1000 USD"]] });
    // What they paid back is a settlement record: listed as left out, never counted a second time.
    const settled = await check(paid, "paid member", report(spend), { total: "0" });
    expect(settled.settlements).toMatchObject({ count: 1, rows: [{ amount: "1000", currency: "USD" }] });

    const removed = await confirmed((confirm) => owner.as(request(app).delete(`/transactions/${t.txId}`)).query({ shares: "keep", ...(confirm ? { confirm } : {}) }));
    expect(removed.status, JSON.stringify(removed.body)).toBe(204);
    await check(owner, "after removal", report(spend), { total: "-48.79", expenses: ["1.21", eur], refunds: refund });
    await check(owner, "after removal, group", { categoryId: spend, scope: "group" }, {
      total: "-32.79",
      expenses: ["1.21", eur],
      refunds: refund,
      otherMembers: ["16", []]
    });
    await check(paid, "paid share after removal", uncategorized, { total: "1000", ownShares: ["1000", ["1000 USD"]] });
  });

  it("answers nothing about a group the caller is not in", async () => {
    const t = await tenShares(app, now.toISOString());
    const stranger = await correctionActor(app);
    for (const query of [{ categoryId: t.groupCategory.expense }, { groupId: t.groupId }]) {
      const res = await stranger.as(request(app).get("/reports/category-records")).query({ ...query, scope: "group" });
      expect(res.status).toBe(404);
    }
  });
});
