import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { confirmed } from "../helpers/confirmed.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker (see docs/development/testing.md).
let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

const REFUSED = "Enter the shares again in the new currency.";
const LOCKED =
  "This expense already has payments or settlement requests, so its currency can't be changed. Record a new expense in the right currency.";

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
  const restateOnce = async (amount: string, extra: object = {}) =>
    edit({
      executionCurrency: "MXN",
      amount: "3600",
      sharedExpense: { enabled: true, title: "Trip", participants: [{ id: (await share()).id, userId: friend.user.id, share: amount }] },
      ...extra
    });
  /** Restates the share, confirming when an accepted one moves. */
  const restate = async (amount: string) => confirmed((confirm) => restateOnce(amount, confirm ? { confirm } : {}));
  const currency = async () => (await prisma.transaction.findUniqueOrThrow({ where: { id } })).executionCurrency;
  return { auth, friend, friendAuth, id, share, accept, edit, restate, restateOnce, currency };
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

  it("asks to confirm before moving an accepted share, then records both currencies", async () => {
    const s = await shared();
    await s.accept();
    const asked = await s.restateOnce("900");
    expect(asked.status, JSON.stringify(asked.body)).toBe(409);
    expect(asked.body.consequences).toEqual([
      expect.objectContaining({ from: "50", currency: "USD", to: "900", toCurrency: "MXN" })
    ]);
    expect(await s.share()).toMatchObject({ currency: "USD", acceptance: "accepted" });
    const res = await s.restate("900");
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await s.share()).toMatchObject({ currency: "MXN", acceptance: "proposed" });
    expect((await s.share()).shareAmount.toFixed()).toBe("900");
    expect((await s.share()).corrections).toEqual([
      expect.objectContaining({ from: "50", fromCurrency: "USD", to: "900", currency: "MXN", ceiling: "0" })
    ]);
  });

  it.each(["unanswered", "rejected"])("notifies an %s invitee of the new currency", async (state) => {
    const s = await shared();
    if (state === "rejected") {
      expect((await request(app).post(`/shared-expenses/${(await s.share()).sharedExpenseId}/reject`).set(s.friendAuth)).status).toBe(200);
    }
    expect((await s.restate("900")).status).toBe(200);
    expect(await s.share()).toMatchObject({ currency: "MXN", acceptance: "proposed" });
    const notices = await prisma.notification.findMany({ where: { userId: s.friend.user.id, type: "shared_expense_updated" } });
    expect(notices).toHaveLength(1);
    expect(notices[0]!.message).toMatch(/900[.,0]* ?MXN|MXN ?900|MX\$ ?900/);
  });

  it("refuses restated shares after a reversed settlement", async () => {
    const s = await shared();
    await s.accept();
    expect((await request(app).post(`/debts/${(await s.share()).id}/settle`).set(s.auth)).status).toBe(200);
    const settlement = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: (await s.share()).id } });
    expect((await request(app).post(`/settlements/${settlement.id}/reversal`).set(s.auth).send({ removeMyTransaction: false })).status).toBe(201);
    // A direct settlement is undone at once by whoever made it.
    const reversal = await prisma.settlementReversal.findFirstOrThrow({ where: { settlementRequestId: settlement.id } });
    expect(reversal.status).toBe("approved");

    const res = await s.restate("50");
    expect(res.status, JSON.stringify(res.body)).toBe(400);
    expect(res.body.issues.fieldErrors.executionCurrency[0]).toBe(LOCKED);
    expect(await s.share()).toMatchObject({ currency: "USD" });
  });

  it("never leaves an acceptance of the old amount when it races the currency edit", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const s = await shared();
      const expenseId = (await s.share()).sharedExpenseId;
      const [edited, accepted] = await Promise.all([
        s.restateOnce("900"),
        request(app).post(`/shared-expenses/${expenseId}/accept`).set(s.friendAuth)
      ]);
      expect([200, 409]).toContain(edited.status);
      expect(accepted.status).toBeLessThan(500);
      const share = await s.share();
      // Either the edit lost and nothing moved, or the share moved and was accepted only after it did.
      expect(share.currency).toBe(await s.currency());
      if (edited.status === 409) expect(share.currency).toBe("USD");
    }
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
      expect(res.body.issues.fieldErrors).toEqual({ executionCurrency: [LOCKED] });
      // The currency reason wins over the share rules: 5 is below the requested or paid amount.
      expect((await s.restate("5")).body.issues.fieldErrors).toEqual({ executionCurrency: [LOCKED] });
      expect((await s.edit({ executionCurrency: "MXN" })).body.issues.fieldErrors).toEqual({ executionCurrency: [LOCKED] });
    }
    expect(await s.currency()).toBe("USD");
    expect(await s.share()).toMatchObject({ currency: "USD", acceptance: "accepted" });
  });

  it("changes freely once sharing is turned off", async () => {
    const s = await shared();
    // Turning sharing off withdraws the invitation, so it asks first.
    const off = await confirmed((confirm) =>
      s.edit({ executionCurrency: "MXN", sharedExpense: { enabled: false }, ...(confirm ? { confirm } : {}) })
    );
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect((await s.edit({ executionCurrency: "USD" })).status).toBe(200);
  });

  it("records a manual payment entered in the same edit as the move", async () => {
    const s = await shared();
    const sam = (share: string, extra: object = {}) => ({
      sharedExpense: { enabled: true, title: "Trip", participants: [{ manualName: "Sam", share, ...extra }] }
    });
    expect((await confirmed((confirm) => s.edit({ ...sam("20"), ...(confirm ? { confirm } : {}) }))).status).toBe(200);
    const res = await s.edit({ executionCurrency: "MXN", amount: "3600", ...sam("360", { paidAmount: "100" }) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { participantName: "Sam", sharedExpense: { transactionId: s.id } } });
    expect(row.corrections).toEqual([
      expect.objectContaining({ from: "20", fromCurrency: "USD", to: "360", currency: "MXN", paidFrom: "0", paidTo: "100" })
    ]);
  });

  it("refuses an income share moved below what is recorded as paid in the new currency", async () => {
    const s = await shared();
    const created = await request(app).post("/transactions").set(s.auth)
      .send({ name: "Gift", type: "income", amount: "200", executionCurrency: "USD", date: new Date().toISOString() });
    const id = created.body.transaction.id as string;
    const sam = (share: string, extra: object = {}) => ({
      sharedExpense: { enabled: true, title: "Gift", participants: [{ manualName: "Sam", share, ...extra }] }
    });
    const edit = (body: object) => request(app).put(`/transactions/${id}`).set(s.auth).send(body);
    expect((await edit(sam("40"))).status).toBe(200);
    const move = (paidAmount: string) => edit({ executionCurrency: "MXN", amount: "3600", ...sam("360", { paidAmount }) });

    const refused = await move("500");
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect(refused.body.issues.fieldErrors["sharedExpense.participants.0.share"]).toEqual([
      "Sam's share cannot be below what was paid plus pending settlement requests."
    ]);
    expect((await move("360")).status).toBe(200);
  });

  it("leaves a cancelled, paid share in its currency and gives its user a new line in the new one", async () => {
    const s = await shared();
    await s.accept();
    const old = await s.share();
    expect((await request(app).post(`/debts/${old.id}/settle`).set(s.auth)).status).toBe(200);
    const sam = { manualName: "Sam", share: "20" };
    const cancel = await confirmed((confirm) =>
      s.edit({ sharedExpense: { enabled: true, title: "Trip", participants: [sam] }, ...(confirm ? { confirm } : {}) })
    );
    expect(cancel.status, JSON.stringify(cancel.body)).toBe(200);

    const moved = await s.edit({
      executionCurrency: "MXN",
      amount: "3600",
      sharedExpense: { enabled: true, title: "Trip", participants: [{ ...sam, share: "360" }] }
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    const added = await s.edit({
      sharedExpense: { enabled: true, title: "Trip", participants: [{ ...sam, share: "360" }, { userId: s.friend.user.id, share: "900" }] }
    });
    expect(added.status, JSON.stringify(added.body)).toBe(200);

    const rows = await prisma.sharedExpenseParticipant.findMany({ where: { userId: s.friend.user.id } });
    const figures = rows.map((row) => [row.currency, row.shareAmount.toFixed(), row.paidAmount.toFixed()]).sort();
    expect(figures).toEqual([["MXN", "900", "0"], ["USD", "0", "50"]]);
  });

  it("restores a cancelled, unpaid share in the new currency and asks its user again", async () => {
    const s = await shared();
    await s.accept();
    const sam = { manualName: "Sam", share: "20" };
    const send = (participants: object[], extra: object = {}) =>
      confirmed((confirm) =>
        s.edit({ sharedExpense: { enabled: true, title: "Trip", participants }, ...extra, ...(confirm ? { confirm } : {}) })
      );
    expect((await send([sam])).status).toBe(200);
    expect((await send([{ ...sam, share: "360" }], { executionCurrency: "MXN", amount: "3600" })).status).toBe(200);
    const restored = await send([{ ...sam, share: "360" }, { userId: s.friend.user.id, share: "900" }]);
    expect(restored.status, JSON.stringify(restored.body)).toBe(200);
    const rows = await prisma.sharedExpenseParticipant.findMany({ where: { userId: s.friend.user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ currency: "MXN", acceptance: "proposed" });
  });

  it("confirms the move of an accepted share that was lowered before, keeping its older entries", async () => {
    const s = await shared();
    await s.accept();
    const lowered = await confirmed((confirm) =>
      s.edit({
        sharedExpense: { enabled: true, title: "Trip", participants: [{ userId: s.friend.user.id, share: "40" }] },
        ...(confirm ? { confirm } : {})
      })
    );
    expect(lowered.status, JSON.stringify(lowered.body)).toBe(200);
    // 30 is numerically lower than 40, but in another currency.
    expect((await s.restateOnce("30")).status).toBe(409);
    const res = await s.restate("30");
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await s.share()).corrections).toEqual([
      expect.objectContaining({ from: "50", to: "40", currency: "USD" }),
      expect.objectContaining({ from: "40", fromCurrency: "USD", to: "30", currency: "MXN" })
    ]);
    expect(await s.share()).toMatchObject({ currency: "MXN", acceptance: "proposed" });
  });

});
