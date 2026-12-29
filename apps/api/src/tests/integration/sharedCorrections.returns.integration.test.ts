import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker. Money flowing back: a share lowered below what was paid is owed back by whoever was paid.
// No API can lower a paid share yet, so the tests seed that state by editing the stored share.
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

type Actor = Awaited<ReturnType<typeof createAuthedUser>> & { accountId: string; expense: string; income: string };

const as = (u: Pick<Actor, "token">, req: request.Test) => req.set("Authorization", `Bearer ${u.token}`);

async function actor(): Promise<Actor> {
  const user = await createAuthedUser(app);
  const [account, expense, income] = await Promise.all([
    as(user, request(app).post("/accounts")).send({ name: "Cash", type: "cash", initialBalance: "1000" }),
    as(user, request(app).post("/categories")).send({ name: "Spend", type: "expense" }),
    as(user, request(app).post("/categories")).send({ name: "Earn", type: "income" })
  ]);
  return { ...user, accountId: account.body.account.id, expense: expense.body.category.id, income: income.body.category.id };
}

/** A pays 100, B accepts a share of 40. */
async function scenario() {
  const [a, b] = [await actor(), await actor()];
  const tx = await as(a, request(app).post("/transactions")).send({
    name: "Dinner",
    amount: "100",
    type: "expense",
    date: "2024-01-15",
    accountId: a.accountId,
    categoryId: a.expense
  });
  expect(tx.status, JSON.stringify(tx.body)).toBe(201);
  const shared = await as(a, request(app).put(`/transactions/${tx.body.transaction.id}`)).send({
    sharedExpense: { enabled: true, title: "Dinner", participants: [{ userId: b.user.id, share: "40" }] }
  });
  expect(shared.status, JSON.stringify(shared.body)).toBe(200);
  const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: b.user.id } });
  expect((await as(b, request(app).post(`/shared-expenses/${row.sharedExpenseId}/accept`))).status).toBe(200);
  return { a, b, id: row.id };
}

type Scenario = Awaited<ReturnType<typeof scenario>>;

const requestFrom = (s: Scenario, who: Actor, amount: string) =>
  as(who, request(app).post(`/debts/${s.id}/settlement-request`)).send({ amount, accountId: who.accountId, categoryId: who.expense });
const approveAs = (who: Actor, requestId: string) =>
  as(who, request(app).post(`/settlements/${requestId}/approve`)).send({ accountId: who.accountId, categoryId: who.income });
const settle = (s: Scenario, who: Actor, body: object = {}) => as(who, request(app).post(`/debts/${s.id}/settle`)).send(body);
const reverse = (who: Actor, requestId: string) =>
  as(who, request(app).post(`/settlements/${requestId}/reversal`)).send({ removeMyTransaction: false });
const row = (s: Scenario) => prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.id } });
const debts = async (who: Actor) => (await as(who, request(app).get("/debts"))).body;
const lower = (s: Scenario, share: string) => prisma.sharedExpenseParticipant.update({ where: { id: s.id }, data: { shareAmount: share } });

/** B paid the full 40 through an approved request, then the share is corrected to 10: A owes B 30. */
async function overpaid() {
  const s = await scenario();
  const paid = await requestFrom(s, s.b, "40");
  expect((await approveAs(s.a, paid.body.settlementRequest.id)).status).toBe(200);
  await lower(s, "10");
  return { ...s, paymentId: paid.body.settlementRequest.id as string };
}

describe("returning money", () => {
  it("shows the owner as the debtor of the excess", async () => {
    const s = await overpaid();
    expect((await debts(s.a)).iOwe).toMatchObject([{ id: s.id, outstandingAmount: "30", debtorUserId: s.a.user.id, creditorUserId: s.b.user.id }]);
    expect((await debts(s.b)).owedToMe).toMatchObject([{ id: s.id, outstandingAmount: "30" }]);
    expect((await requestFrom(s, s.b, "1")).status).toBe(404);
  });

  it("returns it through a request, counted by neither side, and can reverse the return", async () => {
    const s = await overpaid();
    expect((await requestFrom(s, s.a, "31")).status).toBe(400);
    const back = await requestFrom(s, s.a, "30");
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    const id = back.body.settlementRequest.id as string;
    const preview = await as(s.b, request(app).get(`/settlements/${id}/approval-preview`));
    expect(preview.body.preview.debt).toMatchObject({ outstandingBefore: 30, outstandingAfter: 0, statusAfter: "paid" });
    expect((await approveAs(s.b, id)).status).toBe(200);
    expect(Number((await row(s)).paidAmount)).toBe(10);
    expect(await prisma.transaction.count({ where: { userId: { in: [s.a.user.id, s.b.user.id] }, isSettlement: true } })).toBe(4);

    const asked = await reverse(s.a, id);
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    expect((await as(s.b, request(app).post(`/settlement-reversals/${asked.body.reversal.id}/approve`)).send({ removeMyTransaction: false })).status).toBe(200);
    expect(Number((await row(s)).paidAmount)).toBe(40);
  });

  it("refuses a return above what is still owed back at approval", async () => {
    const s = await overpaid();
    const back = await requestFrom(s, s.a, "30");
    await lower(s, "20");
    expect((await approveAs(s.b, back.body.settlementRequest.id)).status).toBe(400);
    expect(Number((await row(s)).paidAmount)).toBe(40);
  });

  it("records an amount already returned, without transactions", async () => {
    const s = await overpaid();
    const before = await prisma.transaction.count();
    expect((await settle(s, s.a)).status).toBe(404);
    expect((await settle(s, s.b)).status).toBe(200);
    expect(Number((await row(s)).paidAmount)).toBe(10);
    expect(await prisma.transaction.count()).toBe(before);
    expect(await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: s.id, debtorUserId: s.a.user.id } })).toMatchObject({ note: null });
  });

  it("keeps the money with a note, only when money is owed back", async () => {
    const s = await overpaid();
    expect((await settle(s, s.b, { keep: true })).status).toBe(200);
    const kept = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: s.id, debtorUserId: s.a.user.id } });
    expect(kept.note).toBe("Kept by the person who was owed it; nothing was returned");

    const plain = await scenario();
    expect((await settle(plain, plain.a, { keep: true })).status).toBe(400);
    expect(Number((await row(plain)).paidAmount)).toBe(0);
  });
});

describe("undoing one's own direct settlement", () => {
  async function settled() {
    const s = await scenario();
    expect((await settle(s, s.a)).status).toBe(200);
    const request_ = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: s.id } });
    return { ...s, requestId: request_.id };
  }

  it("applies at once for the creditor, keeps the history and tells the debtor", async () => {
    const s = await settled();
    const before = await prisma.transaction.findMany({ orderBy: { id: "asc" } });
    const undone = await reverse(s.a, s.requestId);
    expect(undone.status, JSON.stringify(undone.body)).toBe(201);
    expect(undone.body.reversal).toMatchObject({ status: "approved", resolvedByUserId: s.a.user.id });
    expect(Number((await row(s)).paidAmount)).toBe(0);
    expect((await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId } })).status).toBe("reversed");
    expect((await prisma.sharedExpense.findFirstOrThrow({ where: { ownerUserId: s.a.user.id } })).status).toBe("open");
    expect(await prisma.transaction.findMany({ orderBy: { id: "asc" } })).toEqual(before);
    const notice = await prisma.notification.findFirstOrThrow({ where: { userId: s.b.user.id, type: "settlement_reversal_approved" } });
    expect(notice.message).toContain("undid");
    expect((await reverse(s.a, s.requestId)).status).toBe(409);
  });

  it("still waits for the creditor when the debtor asks", async () => {
    const s = await settled();
    const asked = await reverse(s.b, s.requestId);
    expect(asked.body.reversal.status).toBe("requested");
    expect((await reverse(s.a, s.requestId)).status).toBe(409);
    expect(Number((await row(s)).paidAmount)).toBe(40);
  });
});
