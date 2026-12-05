import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test (needs Docker, see CLAUDE.local.md): concurrent direct settlement and approval of one
// debt against a real Postgres. Creditor A shares a 100 expense with debtor B (share 40).
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));
vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

const ROUNDS = 6;

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

type Actor = Awaited<ReturnType<typeof createAuthedUser>> & { accountId: string; expenseCategoryId: string; incomeCategoryId: string };

const as = (u: Pick<Actor, "token">, req: request.Test) => req.set("Authorization", `Bearer ${u.token}`);

async function actor(): Promise<Actor> {
  const user = await createAuthedUser(app);
  const [account, expense, income] = await Promise.all([
    as(user, request(app).post("/accounts")).send({ name: "Cash", type: "cash", initialBalance: "1000" }),
    as(user, request(app).post("/categories")).send({ name: "Spend", type: "expense" }),
    as(user, request(app).post("/categories")).send({ name: "Earn", type: "income" })
  ]);
  return { ...user, accountId: account.body.account.id, expenseCategoryId: expense.body.category.id, incomeCategoryId: income.body.category.id };
}

/** A fresh accepted 40 share of a 100 expense owned by `a`, debtor `b`; returns the participant and expense ids. */
async function freshDebt(a: Actor, b: Actor) {
  const tx = await as(a, request(app).post("/transactions")).send({
    name: "Dinner",
    amount: "100",
    type: "expense",
    date: "2024-01-15",
    accountId: a.accountId,
    categoryId: a.expenseCategoryId
  });
  const transactionId = tx.body.transaction.id as string;
  const shared = await as(a, request(app).put(`/transactions/${transactionId}`)).send({
    sharedExpense: { enabled: true, title: "Dinner split", participants: [{ userId: b.user.id, share: "40" }] }
  });
  expect(shared.status, JSON.stringify(shared.body)).toBe(200);
  const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: b.user.id, sharedExpense: { transactionId } } });
  expect((await as(b, request(app).post(`/shared-expenses/${row.sharedExpenseId}/accept`))).status).toBe(200);
  return { participantId: row.id, sharedExpenseId: row.sharedExpenseId };
}

async function pendingRequest(b: Actor, participantId: string) {
  const res = await as(b, request(app).post(`/debts/${participantId}/settlement-request`)).send({
    amount: "40",
    accountId: b.accountId,
    categoryId: b.expenseCategoryId
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.settlementRequest.id as string;
}

const settle = (a: Actor, participantId: string) => as(a, request(app).post(`/debts/${participantId}/settle`)).send({});
const approve = (a: Actor, requestId: string) =>
  as(a, request(app).post(`/settlements/${requestId}/approve`)).send({ accountId: a.accountId, categoryId: a.incomeCategoryId });

/** Exactly one winner; the loser is a deterministic 409 (lost the race) or 400 (already settled once the winner committed). */
function expectOneWinner(statuses: number[]) {
  expect(statuses.filter((s) => s === 200)).toHaveLength(1);
  expect(statuses.filter((s) => s !== 200).every((s) => s === 409 || s === 400)).toBe(true);
}

/** `paidAmount` equals the sum of approved settlements, never exceeds the share, and the expense is settled iff nothing is unpaid. */
async function expectConsistent(participantId: string, sharedExpenseId: string) {
  const participant = await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: participantId } });
  const approved = await prisma.settlementRequest.findMany({ where: { sharedExpenseParticipantId: participantId, status: "approved" } });
  const sum = approved.reduce((total, r) => total.add(r.amount), participant.shareAmount.sub(participant.shareAmount));
  expect(participant.paidAmount.toFixed()).toBe(sum.toFixed());
  expect(participant.paidAmount.lte(participant.shareAmount)).toBe(true);
  expect(approved).toHaveLength(1);
  expect(Boolean(approved[0]!.debtorTransactionId)).toBe(Boolean(approved[0]!.creditorTransactionId));
  expect(participant.status).toBe("paid");
  const expense = await prisma.sharedExpense.findUniqueOrThrow({ where: { id: sharedExpenseId } });
  expect(expense.status).toBe("settled");
}

describe("direct settlement isolation", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
  }, 180_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  it("lets exactly one of two concurrent direct settlements win and leaves consistent state", async () => {
    const [a, b] = [await actor(), await actor()];
    for (let round = 0; round < ROUNDS; round += 1) {
      const { participantId, sharedExpenseId } = await freshDebt(a, b);
      const results = await Promise.all([settle(a, participantId), settle(a, participantId)]);
      expectOneWinner(results.map((r) => r.status));
      await expectConsistent(participantId, sharedExpenseId);
    }
  });

  it("lets exactly one of a concurrent direct settlement and approval win and leaves consistent state", async () => {
    const [a, b] = [await actor(), await actor()];
    for (let round = 0; round < ROUNDS; round += 1) {
      const { participantId, sharedExpenseId } = await freshDebt(a, b);
      const requestId = await pendingRequest(b, participantId);
      const results = await Promise.all([settle(a, participantId), approve(a, requestId)]);
      expectOneWinner(results.map((r) => r.status));
      await expectConsistent(participantId, sharedExpenseId);
    }
  });
});
