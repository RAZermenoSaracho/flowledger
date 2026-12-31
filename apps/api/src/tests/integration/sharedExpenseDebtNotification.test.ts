import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { confirmed } from "../helpers/confirmed.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test — NOT run in this sandbox (no Docker), see
// docs/development/testing.md. Exercises transactions + shared-expenses + debts +
// notifications together through the real HTTP layer, verifying that
// creating a shared transaction produces a correctly-linked debt for the
// participant and notifications for both sides, and that deleting the
// transaction cascades to clean up the shared expense and its
// notifications (not just the transaction row itself).
let app: Express;

describe("shared expense -> debt -> notification chain", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
  }, 120_000);

  afterAll(async () => {
    await stopTestDatabase();
  });

  it("creating a shared expense transaction produces a debt for the participant and notifications for both parties", async () => {
    const owner = await createAuthedUser(app);
    const participant = await createAuthedUser(app);

    const categoryResponse = await request(app)
      .post("/categories")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ name: "Dinner", type: "expense" });

    const transactionResponse = await request(app)
      .post("/transactions")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({
        name: "Dinner out",
        amount: "100",
        type: "expense",
        date: "2024-01-15",
        categoryId: categoryResponse.body.category.id,
        sharedExpense: {
          title: "Dinner split",
          participants: [
            {
              userId: participant.user.id,
              participantName: "Friend",
              shareAmount: "50"
            }
          ]
        }
      });
    expect(transactionResponse.status).toBe(201);

    const sharedExpenseId = transactionResponse.body.transaction.sharedExpense.id as string;

    // Proposed shares do not count until the participant accepts.
    const beforeAccept = await request(app)
      .get("/debts")
      .set("Authorization", `Bearer ${participant.token}`);
    expect(beforeAccept.body.iOwe).toHaveLength(0);
    expect(beforeAccept.body.awaitingAcceptance).toHaveLength(1);
    await request(app)
      .post(`/shared-expenses/${sharedExpenseId}/accept`)
      .set("Authorization", `Bearer ${participant.token}`);

    // The participant owes the owner: appears in the participant's iOwe list.
    const participantDebts = await request(app)
      .get("/debts")
      .set("Authorization", `Bearer ${participant.token}`);
    expect(participantDebts.body.iOwe).toHaveLength(1);
    expect(participantDebts.body.iOwe[0].outstandingAmount).toBe("50");

    // ...and the owner sees it in owedToMe.
    const ownerDebts = await request(app)
      .get("/debts")
      .set("Authorization", `Bearer ${owner.token}`);
    expect(ownerDebts.body.owedToMe).toHaveLength(1);

    // The participant gets the invitation; the owner is told it was accepted.
    const participantNotifications = await request(app)
      .get("/notifications")
      .set("Authorization", `Bearer ${participant.token}`);
    expect(
      participantNotifications.body.notifications.map((n: { type: string }) => n.type)
    ).toEqual(expect.arrayContaining(["shared_expense_invited"]));

    const ownerNotifications = await request(app)
      .get("/notifications")
      .set("Authorization", `Bearer ${owner.token}`);
    expect(
      ownerNotifications.body.notifications.map((n: { type: string }) => n.type)
    ).toEqual(expect.arrayContaining(["shared_expense_accepted"]));
  });

  it("asks before deleting a shared record, and keeps the invitation when only the record is removed", async () => {
    const owner = await createAuthedUser(app);
    const participant = await createAuthedUser(app);

    const categoryResponse = await request(app)
      .post("/categories")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ name: "Trip", type: "expense" });

    const transactionResponse = await request(app)
      .post("/transactions")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({
        name: "Road trip gas",
        amount: "60",
        type: "expense",
        date: "2024-02-01",
        categoryId: categoryResponse.body.category.id,
        sharedExpense: {
          title: "Gas split",
          participants: [
            {
              userId: participant.user.id,
              participantName: "Friend",
              shareAmount: "30"
            }
          ]
        }
      });
    const transactionId = transactionResponse.body.transaction.id as string;
    const sharedExpenseId = transactionResponse.body.transaction.sharedExpense
      .id as string;

    const remove = (query: Record<string, string> = {}) =>
      request(app).delete(`/transactions/${transactionId}`).query(query).set("Authorization", `Bearer ${owner.token}`);
    const sharedExpense = async () =>
      (await request(app).get(`/shared-expenses/${sharedExpenseId}`).set("Authorization", `Bearer ${owner.token}`)).body.sharedExpense;
    const invitations = async () =>
      (await request(app).get("/debts").set("Authorization", `Bearer ${participant.token}`)).body.awaitingAcceptance;

    // Cancelling is the default and would withdraw the invitation.
    const asked = await remove();
    expect(asked.status, JSON.stringify(asked.body)).toBe(409);
    expect(asked.body).toMatchObject({ code: "confirmation_required", consequences: [{ to: null, acceptance: "proposed" }] });
    expect(await sharedExpense()).toMatchObject({ transactionId, originTransactionDeleted: false });
    expect(await invitations()).toHaveLength(1);

    // Removing only the record changes nothing for the participant, so it does not ask.
    expect((await remove({ shares: "keep" })).status).toBe(204);
    expect(await sharedExpense()).toMatchObject({ transactionId: null, originTransactionDeleted: true });
    expect(await invitations()).toHaveLength(1);
  });

  it("asks before removing only the record of a share that is owed, and the debt stays", async () => {
    const owner = await createAuthedUser(app);
    const participant = await createAuthedUser(app);
    const category = await request(app).post("/categories").set("Authorization", `Bearer ${owner.token}`).send({ name: "Fuel", type: "expense" });
    const created = await request(app).post("/transactions").set("Authorization", `Bearer ${owner.token}`).send({
      name: "Gas", amount: "60", type: "expense", date: "2024-02-01", categoryId: category.body.category.id,
      sharedExpense: { title: "Gas split", participants: [{ userId: participant.user.id, participantName: "Friend", shareAmount: "30" }] }
    });
    const { id, sharedExpense } = created.body.transaction;
    await request(app).post(`/shared-expenses/${sharedExpense.id}/accept`).set("Authorization", `Bearer ${participant.token}`);

    const res = await confirmed((confirm) =>
      request(app).delete(`/transactions/${id}`).query({ shares: "keep", ...(confirm ? { confirm } : {}) }).set("Authorization", `Bearer ${owner.token}`));
    expect(res.status, JSON.stringify(res.body)).toBe(204);
    const debts = await request(app).get("/debts").set("Authorization", `Bearer ${participant.token}`);
    expect(debts.body.iOwe).toMatchObject([{ outstandingAmount: "30" }]);
  });
});
