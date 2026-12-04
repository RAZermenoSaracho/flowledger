import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../../../tests/helpers/authTestUser.js";
import {
  startTestDatabase,
  stopTestDatabase
} from "../../../tests/helpers/testDatabase.js";

// NOT run in this sandbox (no Docker) — see docs/development/testing.md.
let app: Express;

async function createSharedExpenseDebt(owner: { token: string }, participant: { token: string; user: { id: string } }) {
  const categoryResponse = await request(app)
    .post("/categories")
    .set("Authorization", `Bearer ${owner.token}`)
    .send({ name: "Dinner", type: "expense" });
  const categoryId = categoryResponse.body.category.id as string;

  const transactionResponse = await request(app)
    .post("/transactions")
    .set("Authorization", `Bearer ${owner.token}`)
    .send({
      name: "Dinner out",
      amount: "100",
      type: "expense",
      date: "2024-01-15",
      categoryId,
      sharedExpense: {
        title: "Dinner split",
        participants: [
          { userId: participant.user.id, participantName: "Friend", shareAmount: "50" }
        ]
      }
    });

  await request(app)
    .post(`/shared-expenses/${transactionResponse.body.transaction.sharedExpense.id}/accept`)
    .set("Authorization", `Bearer ${participant.token}`);

  return transactionResponse.body.transaction;
}

describe("/debts and /settlements routes", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../../app.js"));
  }, 120_000);

  afterAll(async () => {
    await stopTestDatabase();
  });

  it("requires authentication", async () => {
    const response = await request(app).get("/debts");
    expect(response.status).toBe(401);
  });

  it("shows a shared expense as owedToMe for the owner and iOwe for the participant", async () => {
    const owner = await createAuthedUser(app);
    const participant = await createAuthedUser(app);

    await createSharedExpenseDebt(owner, participant);

    const ownerDebts = await request(app)
      .get("/debts")
      .set("Authorization", `Bearer ${owner.token}`);
    expect(ownerDebts.body.owedToMe).toHaveLength(1);

    const participantDebts = await request(app)
      .get("/debts")
      .set("Authorization", `Bearer ${participant.token}`);
    expect(participantDebts.body.iOwe).toHaveLength(1);
  });

  it("runs a full settlement-request -> approve flow, creating the settlement transactions", async () => {
    const owner = await createAuthedUser(app);
    const participant = await createAuthedUser(app);
    await createSharedExpenseDebt(owner, participant);

    const participantDebts = await request(app)
      .get("/debts")
      .set("Authorization", `Bearer ${participant.token}`);
    const debtId = participantDebts.body.iOwe[0].id as string;

    const debtorAccount = await request(app)
      .post("/accounts")
      .set("Authorization", `Bearer ${participant.token}`)
      .send({ name: "Checking", type: "checking" });
    const debtorCategory = await request(app)
      .post("/categories")
      .set("Authorization", `Bearer ${participant.token}`)
      .send({ name: "Settlements", type: "expense" });

    const settlementRequestResponse = await request(app)
      .post(`/debts/${debtId}/settlement-request`)
      .set("Authorization", `Bearer ${participant.token}`)
      .send({
        amount: "50",
        accountId: debtorAccount.body.account.id,
        categoryId: debtorCategory.body.category.id
      });
    expect(settlementRequestResponse.status).toBe(201);
    const settlementRequestId = settlementRequestResponse.body.settlementRequest
      .id as string;

    const creditorAccount = await request(app)
      .post("/accounts")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ name: "Checking", type: "checking" });
    const creditorCategory = await request(app)
      .post("/categories")
      .set("Authorization", `Bearer ${owner.token}`)
      .send({ name: "Settlements", type: "income" });

    const approveResponse = await request(app)
      .post(`/settlements/${settlementRequestId}/approve`)
      .set("Authorization", `Bearer ${owner.token}`)
      .send({
        accountId: creditorAccount.body.account.id,
        categoryId: creditorCategory.body.category.id
      });

    expect(approveResponse.status).toBe(200);
    expect(approveResponse.body.debt.outstandingAmount).toBe("0");
    expect(approveResponse.body.debt.pendingSettlementAmount).toBe("0");
  });

  it("rejects a pending settlement request", async () => {
    const owner = await createAuthedUser(app);
    const participant = await createAuthedUser(app);
    await createSharedExpenseDebt(owner, participant);

    const participantDebts = await request(app)
      .get("/debts")
      .set("Authorization", `Bearer ${participant.token}`);
    const debtId = participantDebts.body.iOwe[0].id as string;

    const debtorAccount = await request(app)
      .post("/accounts")
      .set("Authorization", `Bearer ${participant.token}`)
      .send({ name: "Checking", type: "checking" });
    const debtorCategory = await request(app)
      .post("/categories")
      .set("Authorization", `Bearer ${participant.token}`)
      .send({ name: "Settlements", type: "expense" });

    const settlementRequestResponse = await request(app)
      .post(`/debts/${debtId}/settlement-request`)
      .set("Authorization", `Bearer ${participant.token}`)
      .send({
        amount: "50",
        accountId: debtorAccount.body.account.id,
        categoryId: debtorCategory.body.category.id
      });
    const settlementRequestId = settlementRequestResponse.body.settlementRequest
      .id as string;

    const rejectResponse = await request(app)
      .post(`/settlements/${settlementRequestId}/reject`)
      .set("Authorization", `Bearer ${owner.token}`);

    expect(rejectResponse.status).toBe(200);
    expect(rejectResponse.body.settlementRequest.status).toBe("rejected");
  });
  it("shows a participant the owner's category only for a Group expense they can see", async () => {
    const owner = await createAuthedUser(app);
    const participant = await createAuthedUser(app);
    const outsider = await createAuthedUser(app);
    const as = (user: { token: string }, req: request.Test) => req.set("Authorization", `Bearer ${user.token}`);
    const expense = (name: string, categoryId: string, groupId?: string) =>
      as(owner, request(app).post("/transactions")).send({
        name,
        amount: "100",
        type: "expense",
        date: "2024-01-15",
        categoryId,
        ...(groupId ? { groupId } : {}),
        sharedExpense: {
          title: name,
          participants: [
            { userId: participant.user.id, participantName: "Friend", shareAmount: "30" },
            { userId: outsider.user.id, participantName: "Other", shareAmount: "30" }
          ]
        }
      });

    const personal = await as(owner, request(app).post("/categories")).send({ name: "Personal", type: "expense" });
    const personalId = personal.body.category.id as string;
    const group = await as(owner, request(app).post("/groups")).send({ name: "Trip" });
    const groupId = group.body.group.id as string;
    await as(owner, request(app).post(`/groups/${groupId}/members`)).send({ userId: participant.user.id });
    const groupCategory = await as(owner, request(app).post(`/groups/${groupId}/categories`)).send({ name: "Trip food", type: "expense" });
    const groupCategoryId = groupCategory.body.category.id as string;

    expect((await expense("Personal dinner", personalId)).status).toBe(201);
    expect((await expense("Group dinner", groupCategoryId, groupId)).status).toBe(201);

    const ownerBody = JSON.stringify((await as(owner, request(app).get("/debts"))).body);
    expect(ownerBody).toContain(personalId);

    const participantBody = JSON.stringify((await as(participant, request(app).get("/debts"))).body);
    expect(participantBody).not.toContain(personalId);
    expect(participantBody).toContain(groupCategoryId);

    const outsiderBody = JSON.stringify((await as(outsider, request(app).get("/debts"))).body);
    expect(outsiderBody).not.toContain(personalId);
    expect(outsiderBody).not.toContain(groupCategoryId);
  });
});
