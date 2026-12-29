import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker (see docs/development/testing.md).
let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

const REFUSED = "Cannot change the currency of a shared transaction without restating the participant shares";

beforeAll(async () => {
  await startTestDatabase();
  ({ app } = await import("../../app.js"));
  ({ prisma } = await import("../../db/prisma.js"));
}, 180_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await stopTestDatabase();
});

/** A USD 200 expense shared with one app user (50). */
async function shared() {
  const [owner, friend] = [await createAuthedUser(app), await createAuthedUser(app)];
  const auth = { Authorization: `Bearer ${owner.token}` };
  const friendAuth = { Authorization: `Bearer ${friend.token}` };
  const created = await request(app).post("/transactions").set(auth).send({
    name: "Trip",
    type: "expense",
    amount: "200",
    executionCurrency: "USD",
    date: new Date().toISOString(),
    sharedExpense: { title: "Trip", participants: [{ userId: friend.user.id, participantName: "F", shareAmount: "50" }] }
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const id = created.body.transaction.id as string;
  const share = () => prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: id } } });
  const accept = async () =>
    expect((await request(app).post(`/shared-expenses/${(await share()).sharedExpenseId}/accept`).set(friendAuth)).status).toBe(200);
  const edit = (body: object) => request(app).put(`/transactions/${id}`).set(auth).send(body);
  const restate = async (amount: string, extra: object = {}) =>
    edit({
      executionCurrency: "MXN",
      amount: "3600",
      sharedExpense: { enabled: true, title: "Trip", participants: [{ id: (await share()).id, userId: friend.user.id, share: amount }] },
      ...extra
    });
  const currency = async () => (await prisma.transaction.findUniqueOrThrow({ where: { id } })).executionCurrency;
  return { auth, friend, friendAuth, id, share, accept, edit, restate, currency };
}

describe("currency of a shared transaction", () => {
  it("refuses a change that leaves the shares behind, on the currency field, and stores nothing", async () => {
    const s = await shared();
    const key = (await request(app).post("/users/me/api-keys").set(s.auth).send({ name: "k", allowWrite: true, lifetime: "1m" })).body.key;

    for (const res of [
      await s.edit({ executionCurrency: "MXN" }),
      await s.edit({ executionCurrency: "MXN", amount: "3600" }),
      await request(app).put(`/v1/transactions/${s.id}`).set({ Authorization: `Bearer ${key}` }).send({ executionCurrency: "MXN" })
    ]) {
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(res.body.issues.fieldErrors).toEqual({ executionCurrency: [REFUSED] });
    }
    expect(await s.currency()).toBe("USD");
    expect((await s.share()).currency).toBe("USD");
    expect((await s.edit({ executionCurrency: "USD", amount: "210" })).status).toBe(200);
  });

  it("moves restated shares to the new currency and proposes an accepted one again", async () => {
    const s = await shared();
    await s.accept();
    const res = await s.restate("50");
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await s.share()).toMatchObject({ currency: "MXN", acceptance: "proposed" });
    expect((await s.share()).shareAmount.toFixed()).toBe("50");
  });

  it("refuses restated shares that have a pending request or a payment", async () => {
    const s = await shared();
    await s.accept();
    const mine = { Authorization: s.friendAuth.Authorization };
    const account = (await request(app).post("/accounts").set(mine).send({ name: "a", type: "checking", currency: "USD" })).body.account.id;
    const category = (await request(app).post("/categories").set(mine).send({ name: "Paid", type: "expense" })).body.category.id;
    const requested = await request(app).post(`/debts/${(await s.share()).id}/settlement-request`).set(mine)
      .send({ amount: "10", accountId: account, categoryId: category });
    expect(requested.status, JSON.stringify(requested.body)).toBe(201);

    for (const settled of [false, true]) {
      if (settled) {
        expect((await request(app).post(`/debts/${(await s.share()).id}/settle`).set(s.auth)).status).toBe(200);
      }
      const res = await s.restate("50");
      expect(res.status, JSON.stringify(res.body)).toBe(400);
      expect(Object.keys(res.body.issues.fieldErrors)).toEqual(["executionCurrency"]);
    }
    expect(await s.currency()).toBe("USD");
    expect(await s.share()).toMatchObject({ currency: "USD", acceptance: "accepted" });
  });

  it("changes freely once sharing is turned off", async () => {
    const s = await shared();
    expect((await s.edit({ executionCurrency: "MXN", sharedExpense: { enabled: false } })).status).toBe(200);
    expect((await s.edit({ executionCurrency: "USD" })).status).toBe(200);
  });
});
