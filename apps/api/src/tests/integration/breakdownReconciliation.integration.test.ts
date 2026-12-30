import { currencyFractionDigits } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { confirmed } from "../helpers/confirmed.js";
import { correctionActor, tenShares, type CorrectionActor } from "../helpers/tenShares.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker. Every breakdown lists records that add up to the figure it explains, at the precision shown.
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

/** Opens one breakdown and checks it by hand: rows to subtotals, subtotals to total, total to the displayed figure. */
async function reconcile(actor: CorrectionActor, label: string, query: object, displayed: string | number) {
  const body = await get(actor, "/reports/category-records", { ...query, limit: 10000 });
  const shown = (value: string | number | null) => new Prisma.Decimal(value ?? 0).toDecimalPlaces(currencyFractionDigits(body.currency));
  const add = (values: Prisma.Decimal[], rounding: string) => values.reduce((sum, value) => sum.plus(value), new Prisma.Decimal(rounding));
  for (const line of body.lines as Json[]) {
    if (line.count === null) continue;
    expect(line.rows, label).toHaveLength(line.count);
    expect(add(line.rows.map((row: Json) => shown(row.counted)), line.rounding).toFixed(), `${label} ${line.key} rows`).toBe(shown(line.subtotal).toFixed());
  }
  expect(add(body.lines.map((line: Json) => shown(line.subtotal)), body.rounding).toFixed(), `${label} lines`).toBe(shown(body.total).toFixed());
  expect(shown(body.total).toFixed(), `${label} displayed`).toBe(shown(displayed).toFixed());
  return body;
}

/** Every budget and report category amount `actor` sees this month, each against its breakdown. */
async function reconcileAll(actor: CorrectionActor, groupId: string) {
  const opened: Json[] = [];
  const personal = await get(actor, "/categories/budgets", { timeZone: "UTC" });
  for (const line of [...personal.budgets, ...personal.groupSpending]) {
    opened.push(await reconcile(actor, "personal budget", { ...month, categoryId: line.categoryId, currency: line.currency }, line.spent));
  }
  const group = await get(actor, "/categories/budgets", { groupId });
  for (const line of group.budgets) {
    opened.push(await reconcile(actor, "group budget", { categoryId: line.categoryId, scope: "group" }, line.spent));
  }
  for (const amountMode of ["net", "gross"]) {
    const report = await get(actor, "/reports/by-category", { ...month, amountMode });
    for (const recordType of ["expense", "income"] as const) {
      for (const row of report[`${recordType}Categories`]) {
        const query = { ...month, amountMode, recordType, currency: report.currency, ...(row.categoryId ? { categoryId: row.categoryId } : {}) };
        opened.push(await reconcile(actor, `report ${amountMode} ${recordType}`, query, row.displayTotal));
      }
    }
  }
  return opened;
}

const nonzero = (body: Json, key: string) => (body.lines as Json[]).some((line) => line.key === key && Number(line.subtotal) !== 0);

describe("every breakdown adds up to the figure it explains", () => {
  it("with ten shares, foreign amounts, refunds, settlements and a removed original", async () => {
    const t = await tenShares(app, now.toISOString());
    const post = async (body: object) => {
      const res = await t.owner.as(request(app).post("/transactions")).send({ name: "x", type: "expense", date: now.toISOString(), ...body });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    };
    const currency = await t.owner.as(request(app).put(`/groups/${t.groupId}`)).send({ currency: "USD" });
    expect(currency.status, JSON.stringify(currency.body)).toBe(200);
    // Three rows that round to a cent more or less than their sum.
    for (let n = 0; n < 3; n += 1) await post({ amount: "0.35", executionCurrency: "EUR", categoryId: t.groupCategory.expense, groupId: t.groupId });
    await post({ type: "income", amount: "50", accountId: t.owner.accountId, expenseOffsetCategoryId: t.groupCategory.expense, categoryId: t.groupCategory.income, groupId: t.groupId });
    // Plain income beside the refund, so the income category keeps a figure.
    await post({ type: "income", amount: "80", accountId: t.owner.accountId, categoryId: t.groupCategory.income, groupId: t.groupId });
    await post({ amount: "20", accountId: t.owner.accountId, categoryId: t.owner.expense });
    for (const [categoryId, actor] of [[t.owner.expense, t.owner], [t.groupCategory.expense, t.owner]] as const) {
      const res = await actor.as(request(app).put(`/categories/${categoryId}`)).send({ monthlyBudget: "100", monthlyBudgetCurrency: "USD" });
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    }
    // One who paid in full, one who has only accepted, and another member's own group expense.
    const [accepted, paid] = [t.people[3]!, t.people[7]!];
    const theirs = await accepted.as(request(app).post("/transactions"))
      .send({ name: "x", type: "expense", date: now.toISOString(), amount: "7", accountId: accepted.accountId, categoryId: t.groupCategory.expense, groupId: t.groupId });
    expect(theirs.status).toBe(201);

    const owners = await reconcileAll(t.owner, t.groupId);
    for (const key of ["expenses", "refunds", "othersShares", "incomeRefunds", "otherMembers"]) {
      expect(owners.some((body) => nonzero(body, key)), key).toBe(true);
    }
    expect(owners.some((body) => (body.lines as Json[]).some((line) => Number(line.rounding) !== 0))).toBe(true);
    for (const person of [accepted, paid]) {
      expect((await reconcileAll(person, t.groupId)).some((body) => nonzero(body, "ownShares"))).toBe(true);
    }

    // Other members' records are one amount: no rows, names, categories or currencies.
    const group = owners.find((body) => body.scope === "group")!;
    const rest = (group.lines as Json[]).find((line) => line.key === "otherMembers")!;
    expect(rest).toEqual({ key: "otherMembers", subtotal: "7", partial: false, rounding: "0", count: null, rows: [] });

    const removed = await confirmed((confirm) => t.owner.as(request(app).delete(`/transactions/${t.txId}`)).query({ shares: "keep", ...(confirm ? { confirm } : {}) }));
    expect(removed.status, JSON.stringify(removed.body)).toBe(204);
    await reconcileAll(t.owner, t.groupId);
    expect((await reconcileAll(paid, t.groupId)).some((body) => nonzero(body, "ownShares"))).toBe(true);
  });

  it("answers nothing about a group the caller is not in", async () => {
    const t = await tenShares(app, now.toISOString());
    const stranger = await correctionActor(app);
    const res = await stranger.as(request(app).get("/reports/category-records")).query({ categoryId: t.groupCategory.expense, scope: "group" });
    expect(res.status).toBe(404);
  });
});
