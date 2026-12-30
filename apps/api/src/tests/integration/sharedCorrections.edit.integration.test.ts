import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { confirmed } from "../helpers/confirmed.js";
import { correctionActor, tenShares } from "../helpers/tenShares.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker. Correcting and cancelling shares: confirmation, what is owed back, history and deleting.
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

/** A pays 300. B accepts 100 and pays it, C accepts 100 and owes it, D is only invited to 50, and Sam (manual) has 40. */
async function scenario() {
  const [a, b, c, d] = [await actor(), await actor(), await actor(), await actor()];
  const tx = await as(a, request(app).post("/transactions")).send({
    name: "Trip", amount: "300", type: "expense", date: "2024-03-10", accountId: a.accountId, categoryId: a.expense
  });
  const txId = tx.body.transaction.id as string;
  const shared = await as(a, request(app).put(`/transactions/${txId}`)).send({
    sharedExpense: {
      enabled: true,
      title: "Trip",
      participants: [
        { userId: b.user.id, share: "100" },
        { userId: c.user.id, share: "100" },
        { userId: d.user.id, share: "50" },
        { manualName: "Sam", share: "40" }
      ]
    }
  });
  expect(shared.status, JSON.stringify(shared.body)).toBe(200);
  const rows = await prisma.sharedExpenseParticipant.findMany({ where: { sharedExpense: { transactionId: txId } } });
  const id = (who: Actor) => rows.find((row) => row.userId === who.user.id)!.id;
  const sam = rows.find((row) => !row.userId)!.id;
  const sharedExpenseId = rows[0]!.sharedExpenseId;
  for (const who of [b, c]) {
    expect((await as(who, request(app).post(`/shared-expenses/${sharedExpenseId}/accept`))).status).toBe(200);
  }
  const paid = await as(b, request(app).post(`/debts/${id(b)}/settlement-request`)).send({ amount: "100", accountId: b.accountId, categoryId: b.expense });
  expect((await approve(a, paid.body.settlementRequest.id)).status).toBe(200);
  return { a, b, c, d, txId, sharedExpenseId, ids: { b: id(b), c: id(c), d: id(d), sam } };
}

type Scenario = Awaited<ReturnType<typeof scenario>>;

const approve = (who: Actor, requestId: string) =>
  as(who, request(app).post(`/settlements/${requestId}/approve`)).send({ accountId: who.accountId, categoryId: who.income });
const row = (id: string) => prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id } });
const shares = async (ids: Scenario["ids"]) =>
  Promise.all([ids.b, ids.c, ids.d, ids.sam].map(async (id) => Number((await prisma.sharedExpenseParticipant.findUnique({ where: { id } }))?.shareAmount ?? -1)));

/** The participant list with these shares; a `null` one is left out. */
const sharing = (s: Scenario, b: string | null, c: string | null, confirm?: string, samPaid?: string) => ({
  sharedExpense: {
    enabled: true,
    participants: [
      ...(b ? [{ id: s.ids.b, userId: s.b.user.id, share: b }] : []),
      ...(c ? [{ id: s.ids.c, userId: s.c.user.id, share: c }] : []),
      { id: s.ids.d, userId: s.d.user.id, share: "50" },
      { id: s.ids.sam, manualName: "Sam", share: "40", ...(samPaid ? { paidAmount: samPaid } : {}) }
    ]
  },
  ...(confirm ? { confirm } : {})
});
const edit = (s: Scenario, body: object) => as(s.a, request(app).put(`/transactions/${s.txId}`)).send(body);
const balances = async (who: Actor) => Number((await as(who, request(app).get("/accounts"))).body.accounts[0].currentBalance);

describe("correcting shares", () => {
  it("lists what changes and does nothing until confirmed, then owes the excess back", async () => {
    const s = await scenario();
    const before = await Promise.all([balances(s.a), balances(s.b)]);

    const asked = await edit(s, sharing(s, "50", "50"));
    expect(asked.status, JSON.stringify(asked.body)).toBe(409);
    expect(asked.body).toMatchObject({ code: "confirmation_required" });
    expect(asked.body.consequences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ participantId: s.ids.b, from: "100", to: "50", paid: "100" }),
        expect.objectContaining({ participantId: s.ids.c, from: "100", to: "50", paid: "0" })
      ])
    );
    expect(await shares(s.ids)).toEqual([100, 100, 50, 40]);

    expect((await edit(s, sharing(s, "50", "50", asked.body.confirm))).status).toBe(200);
    expect(await shares(s.ids)).toEqual([50, 50, 50, 40]);
    expect(await row(s.ids.b)).toMatchObject({ acceptance: "accepted", status: "partial" });
    expect((await row(s.ids.b)).corrections).toMatchObject([{ from: "100", to: "50", ceiling: "100" }]);
    const debts = (await as(s.a, request(app).get("/debts"))).body;
    expect(debts.iOwe).toMatchObject([{ id: s.ids.b, outstandingAmount: "50" }]);
    expect(await Promise.all([balances(s.a), balances(s.b)])).toEqual(before);
    const notice = await prisma.notification.findFirstOrThrow({ where: { userId: s.b.user.id, title: "Share corrected" } });
    expect(notice.message).toContain("owed back to you");

    // Raising back up to the accepted amount needs neither confirmation nor a new acceptance.
    expect((await edit(s, sharing(s, "100", "100"))).status).toBe(200);
    expect(await row(s.ids.b)).toMatchObject({ acceptance: "accepted", status: "paid" });
  });

  it("cancels a removed accepted or paid share, keeps its row and restores it when named again", async () => {
    const s = await scenario();
    const asked = await edit(s, sharing(s, null, null));
    await edit(s, sharing(s, null, null, asked.body.confirm));
    expect(await shares(s.ids)).toEqual([0, 0, 50, 40]);
    expect((await as(s.a, request(app).get("/debts"))).body.iOwe).toMatchObject([{ id: s.ids.b, outstandingAmount: "100" }]);

    const restored = await edit(s, {
      sharedExpense: {
        enabled: true,
        participants: [
          { userId: s.b.user.id, share: "100" },
          { id: s.ids.d, userId: s.d.user.id, share: "50" },
          { id: s.ids.sam, manualName: "Sam", share: "40" }
        ]
      }
    });
    expect(restored.status, JSON.stringify(restored.body)).toBe(200);
    expect(await row(s.ids.b)).toMatchObject({ acceptance: "accepted" });
    expect(Number((await row(s.ids.b)).shareAmount)).toBe(100);
  });

  it("asks again when a payment lands between the refusal and the confirmation", async () => {
    const s = await scenario();
    const pending = await as(s.c, request(app).post(`/debts/${s.ids.c}/settlement-request`)).send({ amount: "60", accountId: s.c.accountId, categoryId: s.c.expense });
    const asked = await edit(s, sharing(s, "100", null));
    expect((await approve(s.a, pending.body.settlementRequest.id)).status).toBe(200);

    const stale = await edit(s, sharing(s, "100", null, asked.body.confirm));

    expect(stale.status).toBe(409);
    expect(stale.body.confirm).not.toBe(asked.body.confirm);
    expect((await shares(s.ids))[1]).toBe(100);
  });

  it("still approves a payment requested before the share was cancelled, owing it back", async () => {
    const s = await scenario();
    const pending = await as(s.c, request(app).post(`/debts/${s.ids.c}/settlement-request`)).send({ amount: "60", accountId: s.c.accountId, categoryId: s.c.expense });
    const asked = await edit(s, sharing(s, "100", null));
    await edit(s, sharing(s, "100", null, asked.body.confirm));

    expect((await approve(s.a, pending.body.settlementRequest.id)).status).toBe(200);
    expect(Number((await row(s.ids.c)).paidAmount)).toBe(60);
    expect((await as(s.a, request(app).get("/debts"))).body.iOwe).toMatchObject([{ id: s.ids.c, outstandingAmount: "60" }]);
  });

  it("refuses a type change while a settlement stands, even once the money went back", async () => {
    const s = await scenario();
    const asked = await edit(s, sharing(s, null, "100"));
    await edit(s, sharing(s, null, "100", asked.body.confirm));
    expect((await as(s.b, request(app).post(`/debts/${s.ids.b}/settle`)).send({})).status).toBe(200);
    expect(Number((await row(s.ids.b)).paidAmount)).toBe(0);

    const flipped = await edit(s, { type: "income", categoryId: s.a.income });

    expect(flipped.status).toBe(400);
    expect(flipped.body.message).toContain("Reverse or withdraw");
  });

  it("lets the owner record and correct what a manual participant paid", async () => {
    const s = await scenario();
    expect((await edit(s, sharing(s, "100", "100", undefined, "40"))).status).toBe(200);
    expect(await row(s.ids.sam)).toMatchObject({ status: "paid" });
    expect((await row(s.ids.sam)).corrections).toMatchObject([{ paidFrom: "0", paidTo: "40" }]);

    await prisma.sharedExpenseParticipant.update({ where: { id: s.ids.sam }, data: { shareAmount: "10" } });
    const before = await prisma.settlementRequest.count();
    const settled = await as(s.a, request(app).post(`/debts/${s.ids.sam}/settle`)).send({ keep: true });

    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    expect(Number((await row(s.ids.sam)).paidAmount)).toBe(10);
    expect(await prisma.settlementRequest.count()).toBe(before);
  });
});

describe("deleting a shared record", () => {
  const remove = (s: Scenario, query = "") => as(s.a, request(app).delete(`/transactions/${s.txId}${query}`));

  it("cancels the shares once confirmed, leaving everyone else's money where it is", async () => {
    const s = await scenario();
    const others = await Promise.all([balances(s.b), balances(s.c)]);
    const asked = await remove(s);
    expect(asked.status).toBe(409);
    expect(await prisma.transaction.count({ where: { id: s.txId } })).toBe(1);

    expect((await remove(s, `?confirm=${asked.body.confirm}`)).status).toBe(204);

    expect(await shares(s.ids)).toEqual([0, 0, -1, -1]);
    expect(Number((await row(s.ids.b)).paidAmount)).toBe(100);
    expect(await prisma.sharedExpense.findUniqueOrThrow({ where: { id: s.sharedExpenseId } })).toMatchObject({
      status: "cancelled",
      transactionId: null
    });
    expect(await Promise.all([balances(s.b), balances(s.c)])).toEqual(others);
    expect((await as(s.a, request(app).get("/debts"))).body.iOwe).toMatchObject([{ id: s.ids.b, outstandingAmount: "100" }]);
  });

  it("only removes the record when asked, and accepted shares keep the original month", async () => {
    const s = await scenario();
    const asked = await remove(s, "?shares=keep");
    expect(asked.status).toBe(409);
    expect((await remove(s, `?shares=keep&confirm=${asked.body.confirm}`)).status).toBe(204);

    expect(await shares(s.ids)).toEqual([100, 100, 50, 40]);
    expect((await prisma.sharedExpense.findUniqueOrThrow({ where: { id: s.sharedExpenseId } })).originDate?.toISOString()).toContain("2024-03-10");
    const cashflow = await as(s.c, request(app).get("/reports/monthly-cashflow?dateFrom=2024-03-01&dateTo=2024-03-31"));
    expect(cashflow.body.cashflow).toMatchObject([{ month: "2024-03", netExpenses: 100 }]);

    await prisma.sharedExpense.update({ where: { id: s.sharedExpenseId }, data: { originDate: null } });
    const unknown = await as(s.c, request(app).get("/reports/monthly-cashflow?dateFrom=2024-03-01&dateTo=2024-03-31"));
    expect(unknown.body).toMatchObject({ cashflow: [], partial: true, undatedShares: ["100 USD"] });
  });

  it("deletes the shared expense by cancelling what was accepted, never the payments", async () => {
    const s = await scenario();
    const asked = await as(s.a, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`));
    expect(asked.status).toBe(409);
    const done = await as(s.a, request(app).delete(`/shared-expenses/${s.sharedExpenseId}?confirm=${asked.body.confirm}`));

    expect(done.status).toBe(204);
    expect(await prisma.settlementRequest.count({ where: { sharedExpenseParticipantId: s.ids.b } })).toBe(1);
    expect(await shares(s.ids)).toEqual([0, 0, -1, -1]);
    expect(await prisma.transaction.count({ where: { id: s.txId } })).toBe(1);
  });
});

describe("the ten-person expense, corrected", () => {
  const correction = (t: Awaited<ReturnType<typeof tenShares>>, amount: string, share: string) => (confirm?: string) =>
    t.owner.as(request(app).put(`/transactions/${t.txId}`)).send({
      amount,
      sharedExpense: { enabled: true, participants: t.people.map((person, index) => ({ id: t.ids[index], userId: person.user.id, share })) },
      ...(confirm ? { confirm } : {})
    });

  it("corrects 11000 to 5500, then raises up to what was accepted without asking again", async () => {
    const t = await tenShares(app);
    expect(await t.figures()).toEqual({ owed: 3600, owesBack: 0, net: 4000, group: 11000, account: -8600 });
    const others = await t.others();

    const res = await confirmed(correction(t, "5500", "500"));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await t.figures()).toEqual({ owed: 1600, owesBack: 1500, net: 2000, group: 5500, account: -3100 });
    expect(await t.others()).toEqual(others);
    const rows = await Promise.all(t.ids.map(row));
    expect(rows.map((r) => Number(r.shareAmount))).toEqual(Array(10).fill(500));
    expect(rows.map((r) => r.acceptance)).toEqual(["proposed", "proposed", "proposed", ...Array(7).fill("accepted")]);

    const undone = await confirmed(correction(t, "11000", "1000"));
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    expect((await Promise.all(t.ids.map(row))).slice(3).map((r) => r.acceptance)).toEqual(Array(7).fill("accepted"));
    expect(await t.figures()).toEqual({ owed: 3600, owesBack: 0, net: 4000, group: 11000, account: -8600 });
  });

  it("approves a payment requested before the share was lowered, owing the excess back", async () => {
    const t = await tenShares(app);
    const asked = await t.ask(3, "1000");
    expect((await confirmed(correction(t, "5500", "500"))).status).toBe(200);
    const approved = await t.approve(asked.body.settlementRequest.id);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(await t.figures()).toMatchObject({ owed: 1100, owesBack: 2000 });
  });

  it("keeps the books consistent when a correction races an approval", async () => {
    const t = await tenShares(app);
    const asked = await t.ask(3, "1000");
    const { body } = await correction(t, "5500", "500")();
    const [edit, approval] = await Promise.all([correction(t, "5500", "500")(body.confirm), t.approve(asked.body.settlementRequest.id)]);
    expect([200, 409]).toContain(edit.status);
    expect([200, 409]).toContain(approval.status);
    const after = await row(t.ids[3]!);
    expect(Number(after.shareAmount)).toBe(edit.status === 200 ? 500 : 1000);
    expect(Number(after.paidAmount)).toBe(approval.status === 200 ? 1000 : 0);
    expect(await t.owner.balance()).toBe((edit.status === 200 ? -5500 : -11000) + (approval.status === 200 ? 3400 : 2400));
  });

  it("never lowers an income share below what was paid and requested", async () => {
    const [owner, participant] = [await correctionActor(app), await correctionActor(app)];
    const created = await owner.as(request(app).post("/transactions"))
      .send({ name: "Gift", amount: "300", type: "income", date: "2024-03-10", accountId: owner.accountId, categoryId: owner.income });
    const txId = created.body.transaction.id as string;
    const send = (share: string | null) => (confirm?: string) => owner.as(request(app).put(`/transactions/${txId}`)).send({
      sharedExpense: share ? { enabled: true, title: "Gift", participants: [{ userId: participant.user.id, share }] } : { enabled: false },
      ...(confirm ? { confirm } : {})
    });
    expect((await send("100")()).status).toBe(200);
    const shareRow = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: participant.user.id } });
    await participant.as(request(app).post(`/shared-expenses/${shareRow.sharedExpenseId}/accept`));
    // Income runs the other way: the owner pays, so the request is the owner's.
    const asked = await owner.as(request(app).post(`/debts/${shareRow.id}/settlement-request`))
      .send({ amount: "60", accountId: owner.accountId, categoryId: owner.expense });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);

    const refused = await owner.as(request(app).put(`/transactions/${txId}`)).send({
      sharedExpense: { enabled: true, participants: [{ id: shareRow.id, userId: participant.user.id, share: "50" }] }
    });
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect((await confirmed(send(null))).status).toBe(200);
    expect(Number((await row(shareRow.id)).shareAmount)).toBe(60);
  });
});
