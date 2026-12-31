import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { confirmed } from "../helpers/confirmed.js";
import { correctionActor, groupCategories, tenShares } from "../helpers/tenShares.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker. Deleting a shared record, with the figures of the owner, the Group and each participant.
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 240_000 });

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

beforeAll(async () => {
  await startTestDatabase();
  ({ app } = await import("../../app.js"));
  ({ prisma } = await import("../../db/prisma.js"));
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await stopTestDatabase();
});

type Ten = Awaited<ReturnType<typeof tenShares>>;

const remove = (t: Ten, query: Record<string, string> = {}) => (confirm?: string) =>
  t.owner.as(request(app).delete(`/transactions/${t.txId}`)).query({ ...query, ...(confirm ? { confirm } : {}) });

describe("deleting the ten-person expense", () => {
  it("cancels the shares: everything paid is owed back and nothing else moves", async () => {
    const t = await tenShares(app);
    const others = await t.others();

    const res = await confirmed(remove(t));
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await t.figures()).toEqual({ owed: 0, owesBack: 3400, net: 0, group: 0, account: 2400 });
    expect(await t.others()).toEqual(others);
  });

  it("only removes the record when asked: what is owed stays", async () => {
    const t = await tenShares(app);
    const others = await t.others();

    const res = await confirmed(remove(t, { shares: "keep" }));
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    expect(await t.figures()).toEqual({ owed: 3600, owesBack: 0, net: 0, group: 0, account: 2400 });
    expect(await t.others()).toEqual(others);
  });

  it("asks again when the confirmation is out of date", async () => {
    const t = await tenShares(app);
    const { body } = await remove(t)();
    const asked = await t.ask(3, "1000");
    expect((await t.approve(asked.body.settlementRequest.id)).status).toBe(200);

    const stale = await remove(t)(body.confirm);
    expect(stale.status).toBe(409);
    expect(stale.body.confirm).not.toBe(body.confirm);
    expect(await prisma.transaction.count({ where: { id: t.txId } })).toBe(1);
  });
});

describe("removing a shared record only", () => {
  async function pair(type: "income" | "expense", extra: (categories: Awaited<ReturnType<typeof groupCategories>>) => object) {
    const [owner, participant] = [await correctionActor(app), await correctionActor(app)];
    const groupId = (await owner.as(request(app).post("/groups")).send({ name: "Home" })).body.group.id as string;
    await owner.as(request(app).post(`/groups/${groupId}/members`)).send({ userId: participant.user.id });
    const categories = await groupCategories(app, owner, groupId);
    const created = await owner.as(request(app).post("/transactions")).send({
      name: "Shared", amount: "100", type, date: "2024-03-10", accountId: owner.accountId, groupId, ...extra(categories)
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const txId = created.body.transaction.id as string;
    const shared = await owner.as(request(app).put(`/transactions/${txId}`))
      .send({ sharedExpense: { enabled: true, title: "Shared", participants: [{ userId: participant.user.id, share: "40" }] } });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    const share = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: participant.user.id } });
    await participant.as(request(app).post(`/shared-expenses/${share.sharedExpenseId}/accept`));
    const keep = () => confirmed((confirm) => owner.as(request(app).delete(`/transactions/${txId}`)).query({ shares: "keep", ...(confirm ? { confirm } : {}) }));
    const group = async () => (await owner.as(request(app).get(`/groups/${groupId}`))).body.group.summary;
    const cancel = () => confirmed((confirm) => owner.as(request(app).delete(`/transactions/${txId}`)).query(confirm ? { confirm } : {}));
    return { owner, participant, share, keep, cancel, group, categories, txId };
  }

  it("keeps an income share at what was paid or less, and counted as before", async () => {
    const p = await pair("income", (categories) => ({ categoryId: categories.income }));
    const before = await p.participant.report();
    expect(before).toMatchObject({ totalNetIncome: 40 });
    expect((await p.keep()).status).toBe(204);
    expect(await p.participant.report()).toMatchObject({ totalNetIncome: before.totalNetIncome, totalNetExpenses: before.totalNetExpenses });
    expect(await p.participant.debts()).toEqual({ owed: 40, owesBack: 0 });
  });

  it("cancels an income share only down to what was already paid", async () => {
    const p = await pair("income", (categories) => ({ categoryId: categories.income }));
    // Income runs the other way: the owner pays the participant.
    const asked = await p.owner.as(request(app).post(`/debts/${p.share.id}/settlement-request`))
      .send({ amount: "30", accountId: p.owner.accountId, categoryId: p.categories.expense });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    expect((await p.participant.approve(asked.body.settlementRequest.id, p.categories.income)).status).toBe(200);

    expect((await p.cancel()).status).toBe(204);
    expect(Number((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: p.share.id } })).shareAmount)).toBe(30);
    expect(await p.participant.debts()).toEqual({ owed: 0, owesBack: 0 });
    expect(await p.participant.balance()).toBe(1030);
  });

  it.each(["keep", "cancel"] as const)("keeps shared card income out of the participant's income after %s", async (path) => {
    const p = await pair("income", (categories) => ({ categoryId: categories.income }));
    const card = (await p.owner.as(request(app).post("/accounts")).send({ name: "Visa", type: "credit_card", currency: "USD" })).body.account.id;
    await prisma.transaction.update({ where: { id: p.txId }, data: { accountId: card, creditCardKind: "cashback" } });
    const asked = await p.owner.as(request(app).post(`/debts/${p.share.id}/settlement-request`))
      .send({ amount: "40", accountId: p.owner.accountId, categoryId: p.categories.expense });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    expect((await p.participant.approve(asked.body.settlementRequest.id, p.categories.income)).status).toBe(200);
    expect(await p.participant.report()).toMatchObject({ totalNetIncome: 0 });

    expect((await p[path]()).status).toBe(204);
    expect(await p.participant.report()).toMatchObject({ totalNetIncome: 0 });
  });

  it("leaves a participant's report and budget as they were for a shared refund", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const p = await pair("income", (categories) => ({ date: today, categoryId: categories.income, expenseOffsetCategoryId: categories.expense }));
    const { participant } = p;
    await participant.as(request(app).post("/transactions")).send({
      name: "Own", amount: "200", type: "expense", date: today, accountId: participant.accountId, categoryId: participant.expense
    });
    // The participant's category for a share is chosen at acceptance; set here directly.
    await prisma.sharedExpenseParticipant.update({ where: { id: p.share.id }, data: { categoryId: participant.expense } });
    await participant.as(request(app).put(`/categories/${participant.expense}`)).send({ monthlyBudget: "1000" });
    const figures = async () => {
      const report = await participant.report();
      const budgets = (await participant.as(request(app).get("/categories/budgets"))).body.budgets;
      return { income: report.totalNetIncome, expenses: report.totalNetExpenses, spent: budgets[0]?.spent, group: (await p.group()).totalIncome };
    };
    // A refund lowers the Group's expense and is never its income.
    expect(await figures()).toEqual({ income: 0, expenses: 160, spent: "160", group: 0 });

    expect((await p.keep()).status).toBe(204);
    expect(await figures()).toEqual({ income: 0, expenses: 160, spent: "160", group: 0 });
  });

  it("keeps a participant's figures for a foreign-currency share after only the owner's record is removed", async () => {
    const [owner, friend] = [await correctionActor(app), await correctionActor(app)];
    const txId = (await owner.as(request(app).post("/transactions")).send({
      name: "Hotel", amount: "100", type: "expense", date: "2024-03-10", executionCurrency: "EUR",
      accountId: owner.accountId, accountAmount: "115", categoryId: owner.expense
    })).body.transaction.id as string;
    const sharing = await owner.as(request(app).put(`/transactions/${txId}`))
      .send({ sharedExpense: { enabled: true, title: "Hotel", participants: [{ userId: friend.user.id, share: "40" }] } });
    expect(sharing.status, JSON.stringify(sharing.body)).toBe(200);
    const { sharedExpenseId } = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: friend.user.id } });
    expect((await friend.as(request(app).post(`/shared-expenses/${sharedExpenseId}/accept`))).status).toBe(200);
    const figures = async () => {
      const { total, lines, excluded } = (await friend.as(request(app).get("/reports/category-records"))).body;
      const own = lines.find((line: { key: string }) => line.key === "ownShares");
      return { total, excluded, count: own.count, amounts: own.rows.map((row: { amount: string; currency: string }) => [row.amount, row.currency]) };
    };
    const before = await figures();
    expect(before.amounts).toEqual([["40", "EUR"]]);

    const removed = await confirmed((confirm) =>
      owner.as(request(app).delete(`/transactions/${txId}`)).query({ shares: "keep", ...(confirm ? { confirm } : {}) })
    );
    expect(removed.status, JSON.stringify(removed.body)).toBe(204);
    expect(await figures()).toEqual(before);
    expect((await owner.report()).totalNetExpenses).toBe(0);
  });

  it("keeps income of a deleted card out of a participant's income after the record is removed", async () => {
    const [owner, friend] = [await correctionActor(app), await correctionActor(app)];
    const card = (await owner.as(request(app).post("/accounts")).send({ name: "Card", type: "credit_card" })).body.account.id as string;
    const txId = (await owner.as(request(app).post("/transactions")).send({
      name: "Reward", amount: "100", type: "income", date: "2024-03-10", accountId: card, categoryId: owner.income
    })).body.transaction.id as string;
    await owner.as(request(app).put(`/transactions/${txId}`))
      .send({ sharedExpense: { enabled: true, title: "Reward", participants: [{ userId: friend.user.id, share: "40" }] } });
    const { sharedExpenseId } = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: friend.user.id } });
    expect((await friend.as(request(app).post(`/shared-expenses/${sharedExpenseId}/accept`))).status).toBe(200);
    expect((await owner.as(request(app).delete(`/accounts/${card}`)).query({ confirm: "true" })).status).toBe(204);

    const removed = await confirmed((confirm) =>
      owner.as(request(app).delete(`/transactions/${txId}`)).query({ shares: "keep", ...(confirm ? { confirm } : {}) })
    );
    expect(removed.status, JSON.stringify(removed.body)).toBe(204);
    expect((await friend.report()).totalNetIncome).toBe(0);
  });

});
