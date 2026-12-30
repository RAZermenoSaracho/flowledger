import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { confirmed } from "../helpers/confirmed.js";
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

/** A pays (or, for income, receives) 100 and B accepts a share of 40. */
async function scenario(type: "expense" | "income" = "expense") {
  const [a, b] = [await actor(), await actor()];
  const tx = await as(a, request(app).post("/transactions")).send({
    name: "Dinner",
    amount: "100",
    type,
    date: "2024-01-15",
    accountId: a.accountId,
    categoryId: a[type]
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

describe("restoring a share after its excess was waived", () => {
  const restore = (s: Scenario, share: string) => async () => {
    const sharedExpenseId = (await row(s)).sharedExpenseId;
    const tx = await prisma.sharedExpense.findUniqueOrThrow({ where: { id: sharedExpenseId } });
    return confirmed((confirm) => as(s.a, request(app).put(`/transactions/${tx.transactionId}`)).send({
      sharedExpense: share === "0" ? { enabled: false } : { enabled: true, participants: [{ id: s.id, userId: s.b.user.id, share }] },
      ...(confirm ? { confirm } : {})
    }));
  };
  const correct = (s: Scenario, share: string) => restore(s, share)();

  /** B pays 40, the share is corrected to `lowered` and B keeps nothing extra: the excess is waived. */
  async function waived(lowered: string) {
    const s = await scenario();
    const paid = await requestFrom(s, s.b, "40");
    expect((await approveAs(s.a, paid.body.settlementRequest.id)).status).toBe(200);
    expect((await correct(s, lowered)).status).toBe(200);
    expect((await settle(s, s.b, { keep: true })).status).toBe(200);
    return s;
  }

  it("does not charge the waived money again", async () => {
    const s = await waived("10");
    expect((await correct(s, "40")).status).toBe(400);
    expect((await debts(s.b)).iOwe).toHaveLength(0);
  });

  it("asks the participant to accept anything above what they were left with", async () => {
    const s = await scenario();
    const paid = await requestFrom(s, s.b, "40");
    expect((await approveAs(s.a, paid.body.settlementRequest.id)).status).toBe(200);
    expect((await correct(s, "0")).status).toBe(200);
    expect((await settle(s, s.b, { keep: true })).status).toBe(200);
    expect((await correct(s, "40")).status).toBe(200);
    expect(await row(s)).toMatchObject({ acceptance: "proposed" });
    expect((await debts(s.b)).iOwe).toHaveLength(0);
  });
});

describe("a participant who blocked the owner", () => {
  it.each(["0", "10"])("cannot have their share raised again from %s", async (lowered) => {
    const s = await scenario();
    const { transactionId } = await prisma.sharedExpense.findUniqueOrThrow({ where: { id: (await row(s)).sharedExpenseId } });
    const send = (participants: object[]) => confirmed((confirm) => as(s.a, request(app).put(`/transactions/${transactionId}`))
      .send({ sharedExpense: { enabled: true, participants }, ...(confirm ? { confirm } : {}) }));
    const line = (share: string) => ({ id: s.id, userId: s.b.user.id, share });
    expect((await send([line(lowered === "0" ? "40" : lowered)])).status).toBe(200);
    if (lowered === "0") {
      await confirmed((confirm) => as(s.a, request(app).put(`/transactions/${transactionId}`))
        .send({ sharedExpense: { enabled: false }, ...(confirm ? { confirm } : {}) }));
      expect(Number((await row(s)).shareAmount)).toBe(0);
    }
    expect((await as(s.b, request(app).post("/users/blocks")).send({ userId: s.a.user.id })).status).toBe(201);

    expect((await send([line("40")])).status).toBe(400);
    expect((await send([line(lowered), { userId: s.b.user.id, share: "5" }])).status).toBe(400);
    expect(Number((await row(s)).shareAmount)).toBe(Number(lowered));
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
    expect(notice.message).toContain("owed again");
    expect((await reverse(s.a, s.requestId)).status).toBe(409);
  });

  it("still waits for the creditor when the debtor asks", async () => {
    const s = await settled();
    const asked = await reverse(s.b, s.requestId);
    expect(asked.body.reversal.status).toBe("requested");
    expect((await reverse(s.a, s.requestId)).status).toBe(409);
    expect(Number((await row(s)).paidAmount)).toBe(40);
  });

  it("needs the other person's approval when it would erase money owed back to them", async () => {
    const s = await settled();
    await lower(s, "0");
    const asked = await reverse(s.a, s.requestId);
    expect(asked.body.reversal.status).toBe("requested");
    expect(Number((await row(s)).paidAmount)).toBe(40);
    expect((await as(s.b, request(app).post(`/settlement-reversals/${asked.body.reversal.id}/approve`)).send({ removeMyTransaction: false })).status).toBe(200);
    expect(Number((await row(s)).paidAmount)).toBe(0);
    const notice = await prisma.notification.findFirstOrThrow({ where: { userId: s.a.user.id, type: "settlement_reversal_approved" } });
    expect(notice.message).not.toContain("owed again");
  });

  it("also needs approval to take back a return once the share is raised again", async () => {
    const s = await overpaid();
    expect((await settle(s, s.b)).status).toBe(200);
    const returned = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: s.id, debtorUserId: s.a.user.id } });
    await lower(s, "40");
    expect((await reverse(s.b, returned.id)).body.reversal.status).toBe("requested");
  });
});

describe("other shapes of money owed back", () => {
  it("does not tell the person returning money that a settlement of theirs was approved", async () => {
    const s = await overpaid();
    expect((await settle(s, s.b)).status).toBe(200);
    const notices = await prisma.notification.findMany({ where: { userId: s.a.user.id, senderUserId: s.b.user.id } });
    const about = notices.filter((n) => n.message.includes("money back"));
    expect(about.map((n) => n.type).sort()).toEqual(["settlement_approved", "settlement_payment_registration_needed"]);
  });

  it("returns an income share, where the participant was the one paid", async () => {
    const s = await scenario("income");
    expect((await settle(s, s.b)).status).toBe(200);
    await lower(s, "10");
    expect((await debts(s.b)).iOwe).toMatchObject([{ id: s.id, outstandingAmount: "30", creditorUserId: s.a.user.id }]);
    const back = await requestFrom(s, s.b, "30");
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    expect((await approveAs(s.a, back.body.settlementRequest.id)).status).toBe(200);
    expect(Number((await row(s)).paidAmount)).toBe(10);
  });

  it("returns from an account in another currency, keeping the debt in its own", async () => {
    const s = await overpaid();
    const pesos = await as(s.a, request(app).post("/accounts")).send({ name: "Pesos", type: "cash", currency: "MXN", initialBalance: "1000" });
    const accountId = pesos.body.account.id as string;
    const back = await as(s.a, request(app).post(`/debts/${s.id}/settlement-request`)).send({ amount: "30", accountAmount: "540", accountId, categoryId: s.a.expense });
    expect(back.status, JSON.stringify(back.body)).toBe(201);
    expect((await approveAs(s.b, back.body.settlementRequest.id)).status).toBe(200);
    expect(Number((await row(s)).paidAmount)).toBe(10);
    const { accounts } = (await as(s.a, request(app).get("/accounts"))).body as { accounts: { id: string; currentBalance: string }[] };
    expect(Number(accounts.find((account) => account.id === accountId)!.currentBalance)).toBe(460);
  });

  it("shows the excess of a manual participant as the owner's debt", async () => {
    const a = await actor();
    const tx = await as(a, request(app).post("/transactions")).send({ name: "Taxi", amount: "100", type: "expense", date: "2024-01-15", accountId: a.accountId, categoryId: a.expense });
    await as(a, request(app).put(`/transactions/${tx.body.transaction.id}`)).send({ sharedExpense: { enabled: true, title: "Taxi", participants: [{ manualName: "Sam", share: "40" }] } });
    const { id } = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { participantName: "Sam", sharedExpense: { ownerUserId: a.user.id } } });
    expect((await as(a, request(app).post(`/debts/${id}/settle`)).send({})).status).toBe(200);
    await prisma.sharedExpenseParticipant.update({ where: { id }, data: { shareAmount: "10" } });
    expect((await debts(a)).iOwe).toMatchObject([{ id, outstandingAmount: "30" }]);
    // Nobody can approve a request for a manual participant, so the owner records the return.
    expect((await as(a, request(app).post(`/debts/${id}/settle`)).send({})).status).toBe(200);
    expect(Number((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id } })).paidAmount)).toBe(10);
  });

  it("counts money owed back against the person holding it in net worth", async () => {
    const s = await overpaid();
    const netWorth = async (who: Actor) => (await as(who, request(app).get("/reports/financial-overview"))).body.netWorth;
    expect(await netWorth(s.a)).toMatchObject({ accounts: 940, iOwe: 30, owedToMe: 0, total: 910 });
    expect(await netWorth(s.b)).toMatchObject({ accounts: 960, iOwe: 0, owedToMe: 30, total: 990 });
  });
});
