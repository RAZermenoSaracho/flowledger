import { readFileSync } from "node:fs";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { confirmed } from "../helpers/confirmed.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

const migration = new URL(
  "../../../../../database/prisma/migrations/20261229000000_settlement_mark_share_category/migration.sql",
  import.meta.url
);

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

beforeAll(async () => {
  await startTestDatabase();
  ({ prisma } = await import("../../db/prisma.js"));
  ({ app } = await import("../../app.js"));
}, 90_000);

afterAll(async () => {
  await prisma.$disconnect();
  await stopTestDatabase();
});

async function actor() {
  const { token, user } = await createAuthedUser(app);
  const auth = { Authorization: `Bearer ${token}` };
  const account = (await request(app).post("/accounts").set(auth).send({ name: "a", type: "checking", currency: "MXN" })).body.account.id as string;
  const category = async (type = "expense") =>
    (await request(app).post("/categories").set(auth).send({ name: `c${Math.random()}`, type })).body.category.id as string;
  const expense = async () => {
    const res = await request(app).post("/transactions").set(auth).send({
      name: "tx", type: "expense", amount: "3000", accountId: account, categoryId: await category(), date: new Date().toISOString()
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.transaction.id as string;
  };
  const balance = async () => (await request(app).get("/accounts").set(auth)).body.accounts.map((a: { currentBalance: unknown }) => a.currentBalance);
  return { auth, user, account, category, expense, balance };
}

describe("settlement mark migration over existing rows", () => {
  it("marks only settlement payment records and leaves every balance unchanged", async () => {
    const owner = await actor();
    const debtor = await actor();

    /** A shared expense with one approved settlement, as the app recorded it before the mark existed. */
    const settled = async () => {
      const original = await owner.expense();
      const put = (body: object) => request(app).put(`/transactions/${original}`).set(owner.auth).send(body);
      expect((await put({ sharedExpense: { enabled: true, title: "Dinner", participants: [{ userId: debtor.user.id, share: "1000" }] } })).status).toBe(200);
      const share = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: original } } });
      expect((await request(app).post(`/shared-expenses/${share.sharedExpenseId}/accept`).set(debtor.auth)).status).toBe(200);
      const asked = await request(app).post(`/debts/${share.id}/settlement-request`).set(debtor.auth)
        .send({ amount: "1000", accountId: debtor.account, categoryId: await debtor.category() });
      expect(asked.status, JSON.stringify(asked.body)).toBe(201);
      const pending = await prisma.settlementRequest.findFirstOrThrow({ where: { status: "pending" } });
      const approved = await request(app).post(`/settlements/${pending.id}/approve`).set(owner.auth)
        .send({ accountId: owner.account, categoryId: await owner.category("income") });
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      const done = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: pending.id } });
      return { original, put, payments: [done.debtorTransactionId!, done.creditorTransactionId!] };
    };

    const kept = await settled();
    // Sharing removed: no SharedExpense or request is left, only the settlement_payment relation.
    const unshared = await settled();
    // The repayment is owed back now, so removing sharing asks first and keeps the cancelled share. The rows this
    // migration meets were written before that, with the shared expense gone.
    expect((await confirmed((confirm) => unshared.put({ sharedExpense: { enabled: false }, ...(confirm ? { confirm } : {}) }))).status).toBe(200);
    await prisma.sharedExpense.delete({ where: { transactionId: unshared.original } });
    expect(await prisma.sharedExpense.count({ where: { transactionId: unshared.original } })).toBe(0);
    // A payment record that was itself shared (refused since the mark) is left as it is.
    const reshared = await settled();
    await prisma.sharedExpense.create({ data: { ownerUserId: owner.user.id, transactionId: reshared.payments[1]!, title: "x", totalAmount: 1 } });
    const ordinary = await owner.expense();

    const before = [await owner.balance(), await debtor.balance()];

    await prisma.$executeRawUnsafe('ALTER TABLE "Transaction" DROP COLUMN "isSettlement"');
    await prisma.$executeRawUnsafe('ALTER TABLE "SharedExpenseParticipant" DROP COLUMN "categoryId"');
    const statements = readFileSync(migration, "utf8").replace(/^--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean);
    for (const statement of statements) await prisma.$executeRawUnsafe(statement);

    const marked = (await prisma.transaction.findMany({ where: { isSettlement: true }, select: { id: true } })).map((t) => t.id);
    expect(marked.sort()).toEqual([...kept.payments, ...unshared.payments, reshared.payments[0]!].sort());
    for (const id of [kept.original, unshared.original, reshared.original, ordinary, reshared.payments[1]!]) {
      expect(marked).not.toContain(id);
    }
    expect([await owner.balance(), await debtor.balance()]).toEqual(before);
  }, 60_000);
});
