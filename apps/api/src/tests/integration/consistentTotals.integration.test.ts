import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see docs/development/testing.md).

vi.mock("../../modules/currencies/services/read.service.js", async (importOriginal) => {
  const getExchangeRate = async (from: string, to: string) => (from === to ? 1 : 1.1549);
  return {
    ...(await importOriginal<object>()),
    getExchangeRate,
    getDisplayRate: async (from: string, to: string) => ({ rate: await getExchangeRate(from, to), stale: false, asOf: null })
  };
});

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function session() {
  const auth = await createAuthedUser(app);
  const headers = { Authorization: `Bearer ${auth.token}` };
  const send = async (method: "get" | "post" | "put" | "patch", url: string, body?: object) => {
    const res = await request(app)[method](url).set(headers).send(body);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body as Json;
  };
  await send("patch", "/users/me", { name: "Test", email: auth.user.email, preferredCurrency: "USD" });
  const account = (await send("post", "/accounts", { name: "Cash", type: "cash", currency: "EUR" })).account.id as string;
  const add = async (body: object) =>
    (await send("post", "/transactions", { type: "expense", name: "Lunch", accountId: account, executionCurrency: "EUR", ...body })).transaction.id as string;
  return { id: auth.user.id, send, add };
}

/** `YYYY-MM-DD` bounds and a mid-month instant of the month `back` months before this one, in UTC. */
function month(back: number) {
  const now = new Date();
  const [y, m] = [now.getUTCFullYear(), now.getUTCMonth() - back];
  const day = (date: Date) => date.toISOString().slice(0, 10);
  return {
    key: day(new Date(Date.UTC(y, m, 1))).slice(0, 7),
    date: (back ? new Date(Date.UTC(y, m, 15, 12)) : now).toISOString(),
    range: `dateFrom=${day(new Date(Date.UTC(y, m, 1)))}&dateTo=${day(new Date(Date.UTC(y, m + 1, 0)))}&timeZone=UTC`
  };
}

describe("one total for the same records (real Postgres)", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
  }, 180_000);
  afterAll(async () => {
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  it("adds per currency and converts once in every report, budget and summary", async () => {
    const owner = await session();
    const friend = await session();
    const group = (await owner.send("post", "/groups", { name: "Trip", currency: "USD" })).group.id as string;
    await owner.send("post", `/groups/${group}/members`, { userId: friend.id });
    const food = (await owner.send("post", `/groups/${group}/categories`, { name: "Food", type: "expense" })).category.id as string;
    await owner.send("put", `/categories/${food}`, { monthlyBudget: "100", monthlyBudgetCurrency: "USD" });
    // The friend files their shares under a budgeted category of their own.
    const meals = (await friend.send("post", "/categories", { name: "Meals", type: "expense" })).category.id as string;
    await friend.send("put", `/categories/${meals}`, { monthlyBudget: "100", monthlyBudgetCurrency: "USD" });

    // Three expenses of 2 EUR a month, each with 1 EUR accepted by the friend: 3 EUR net on both sides.
    for (const back of [0, 1]) {
      for (const user of [owner, friend]) await user.add({ type: "income", name: "Pay", amount: "100", date: month(back).date });
      for (let n = 0; n < 3; n += 1) {
        const id = await owner.add({ amount: "2", date: month(back).date, groupId: group, categoryId: food });
        await owner.send("put", `/transactions/${id}`, { sharedExpense: { enabled: true, title: "Lunch", participants: [{ userId: friend.id, share: "1" }] } });
        const share = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: id } } });
        await friend.send("post", `/shared-expenses/${share.sharedExpenseId}/accept`, { categoryId: meals });
      }
    }

    const { key, range } = month(0);
    const net = async (user: typeof owner, categoryId: string) => {
      const { summary } = await user.send("get", `/reports/summary?${range}`);
      const rows = (await user.send("get", `/reports/by-category?${range}`)).expenseCategories;
      const records = await user.send("get", `/reports/category-records?${range}&categoryId=${categoryId}`);
      const cashflow = (await user.send("get", `/reports/monthly-cashflow?${range}`)).cashflow;
      const overview = await user.send("get", "/reports/financial-overview?timeZone=UTC");
      const budgets = await user.send("get", "/categories/budgets?timeZone=UTC");
      return {
        summary: summary.totalNetExpenses,
        byCategory: rows[0].total,
        records: Number(records.total),
        cashflow: cashflow.find((row: Json) => row.month === key).netExpenses,
        budget: Number([...budgets.budgets, ...budgets.groupSpending].find((line: Json) => line.categoryId === categoryId).spent),
        savingsRate: overview.savingsRate.netExpenses
      };
    };
    const all = (value: number) => ({ summary: value, byCategory: value, records: value, cashflow: value, budget: value, savingsRate: value });

    // 6.93 of expenses less 3.46 of others' shares.
    expect(await net(owner, food)).toEqual(all(3.47));
    // Three shares of 1 EUR: 3.46, not three times 1.15.
    expect(await net(friend, meals)).toEqual(all(3.46));

    // The Group counts every expense in full, in its page totals and its shared budget alike.
    expect((await owner.send("get", `/categories/budgets?groupId=${group}`)).spending.spent).toBe("6.93");
    expect((await owner.send("get", `/groups/${group}`)).group.summary.totalExpenses).toBe(13.86);
  });

  it.each([
    // 20:00 on 31 October in Mexico City is already November in UTC.
    ["America/Mexico_City", "2026-11-01T02:00:00.000Z", "2026-10", "2026-10-01", "2026-10-31"],
    // 01:00 on 1 November in Tokyo is still October in UTC.
    ["Asia/Tokyo", "2026-10-31T16:00:00.000Z", "2026-11", "2026-11-01", "2026-11-30"]
  ])("puts a month-end expense in the %s month everywhere", async (timeZone, date, key, from, to) => {
    const user = await session();
    await user.add({ amount: "3", date });

    const range = `dateFrom=${from}&dateTo=${to}&timeZone=${encodeURIComponent(timeZone)}`;
    const where = { and: [{ field: "date", op: ">=", value: from }, { field: "date", op: "<=", value: to }] };
    const list = `query=${encodeURIComponent(JSON.stringify({ where }))}&timeZone=${encodeURIComponent(timeZone)}`;

    expect((await user.send("get", `/reports/summary?${range}`)).summary.totalNetExpenses).toBe(3.46);
    expect((await user.send("get", `/reports/by-category?${range}`)).expenseCategories[0].total).toBe(3.46);
    expect((await user.send("get", `/reports/monthly-cashflow?${range}`)).cashflow).toMatchObject([{ month: key, netExpenses: 3.46 }]);
    expect((await user.send("get", `/transactions?${list}`)).data).toHaveLength(1);
    expect((await user.send("get", `/transactions/summary?${list}`)).expenses).toBeGreaterThan(0);
  });
});
