import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { auditLog } from "../../utils/auditLog.js";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { confirmed } from "../helpers/confirmed.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test (needs Docker, see CLAUDE.local.md): hiding and reversing settlements on REST, /v1 and MCP
// against a real Postgres, with debtor B, creditor A and stranger C.
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 240_000 });

let app: Express;
let server: Server;
let baseUrl: string;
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

interface Scenario {
  a: Actor;
  b: Actor;
  c: Actor;
  transactionId: string;
  sharedExpenseId: string;
  participantId: string;
}

/** A shares a 100 expense with B (share 40) and B accepts; C is an unrelated user. */
async function scenario(): Promise<Scenario> {
  const [a, b, c] = [await actor(), await actor(), await actor()];
  const tx = await as(a, request(app).post("/transactions")).send({
    name: "Dinner",
    amount: "100",
    type: "expense",
    date: "2024-01-15",
    accountId: a.accountId,
    categoryId: a.expenseCategoryId
  });
  expect(tx.status).toBe(201);
  const transactionId = tx.body.transaction.id as string;
  const shared = await as(a, request(app).put(`/transactions/${transactionId}`)).send({
    sharedExpense: { enabled: true, title: "Dinner split", participants: [{ userId: b.user.id, share: "40" }] }
  });
  expect(shared.status, JSON.stringify(shared.body)).toBe(200);
  const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: b.user.id, sharedExpense: { transactionId } } });
  expect((await as(b, request(app).post(`/shared-expenses/${row.sharedExpenseId}/accept`))).status).toBe(200);
  return { a, b, c, transactionId, sharedExpenseId: row.sharedExpenseId, participantId: row.id };
}

async function requestSettlement(s: Scenario, amount: string) {
  const res = await as(s.b, request(app).post(`/debts/${s.participantId}/settlement-request`)).send({
    amount,
    accountId: s.b.accountId,
    categoryId: s.b.expenseCategoryId
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.settlementRequest.id as string;
}

const approve = (s: Scenario, requestId: string) =>
  as(s.a, request(app).post(`/settlements/${requestId}/approve`)).send({ accountId: s.a.accountId, categoryId: s.a.incomeCategoryId });

/** Both users' transactions, relations and account balances exactly as stored and as the API reports them. */
async function moneySnapshot(s: Scenario) {
  const userIds = [s.a.user.id, s.b.user.id];
  const transactions = await prisma.transaction.findMany({ where: { userId: { in: userIds } }, orderBy: { id: "asc" } });
  const relations = await prisma.transactionRelation.findMany({
    where: { transactionId: { in: transactions.map((t) => t.id) } },
    orderBy: { id: "asc" }
  });
  const accounts = await prisma.account.findMany({ where: { userId: { in: userIds } }, orderBy: { id: "asc" } });
  const apiAccounts = await Promise.all([s.a, s.b].map(async (u) => (await as(u, request(app).get("/accounts"))).body));
  return JSON.stringify({ transactions, relations, accounts, apiAccounts });
}

const participantRow = (s: Scenario) => prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } });
const expenseRow = (s: Scenario) => prisma.sharedExpense.findUnique({ where: { id: s.sharedExpenseId } });

/** A settled share: B requested the whole 40 and A approved it, which creates both settlement transactions. */
async function paidScenario() {
  const s = await scenario();
  const requestId = await requestSettlement(s, "40");
  expect((await approve(s, requestId)).status).toBe(200);
  expect((await participantRow(s)).status).toBe("paid");
  expect((await expenseRow(s))!.status).toBe("settled");
  return { s, requestId };
}

const reversalPost = (u: Pick<Actor, "token">, requestId: string, removeMyTransaction: boolean) =>
  as(u, request(app).post(`/settlements/${requestId}/reversal`)).send({ removeMyTransaction });
const decide = (u: Pick<Actor, "token">, reversalId: string, action: "approve" | "reject" | "cancel", body: Record<string, unknown> = {}) =>
  as(u, request(app).post(`/settlement-reversals/${reversalId}/${action}`)).send(action === "approve" ? { removeMyTransaction: false, ...body } : {});
const attempt = (id: string) => prisma.settlementReversal.findUniqueOrThrow({ where: { id } });
const settlementRow = (id: string) => prisma.settlementRequest.findUniqueOrThrow({ where: { id } });
const txUpdatedAt = async (id: string) => (await prisma.transaction.findUniqueOrThrow({ where: { id } })).updatedAt.toISOString();
const debtsOf = async (u: Pick<Actor, "token">) => (await as(u, request(app).get("/debts"))).body;
const nestedRows = (debts: Record<string, any>[]) => debts.flatMap((debt) => debt.settlementRequests as Record<string, any>[]); // eslint-disable-line @typescript-eslint/no-explicit-any

describe("settlement hide and reversal", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
    server = app.listen(0);
    baseUrl = loopbackOrigin(server);
  }, 180_000);

  afterAll(async () => {
    server?.close();
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  describe("hide", () => {
    it("hides only for the caller, never changes money, debt or notifications, and is idempotent", async () => {
      const { s, requestId } = await paidScenario();
      const before = await moneySnapshot(s);
      const notifications = await prisma.notification.count();

      const first = await as(s.a, request(app).delete(`/settlements/${requestId}`));
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      const hiddenAt = (await settlementRow(requestId)).hiddenByCreditorAt;
      expect(hiddenAt).not.toBeNull();
      expect((await as(s.a, request(app).delete(`/settlements/${requestId}`))).status).toBe(200);

      const row = await settlementRow(requestId);
      expect(row.hiddenByCreditorAt).toEqual(hiddenAt);
      expect(row).toMatchObject({ status: "approved", hiddenByDebtorAt: null });
      expect(await moneySnapshot(s)).toBe(before);
      expect(await prisma.notification.count()).toBe(notifications);
      expect((await participantRow(s)).status).toBe("paid");
      expect((await expenseRow(s))!.status).toBe("settled");
      expect(JSON.stringify(first.body)).not.toContain("hiddenBy");

      const creditorView = await debtsOf(s.a);
      expect(nestedRows([...creditorView.owedToMe, ...creditorView.settledDebts]).map((r) => r.id)).not.toContain(requestId);
      const debtorView = await debtsOf(s.b);
      expect(debtorView.approvedSettlementRequests.map((r: { id: string }) => r.id)).toContain(requestId);
      expect(JSON.stringify(debtorView)).not.toContain("hiddenBy");

      const hideByDebtor = await as(s.b, request(app).delete(`/settlements/${requestId}`));
      expect(hideByDebtor.status).toBe(200);
      expect((await debtsOf(s.b)).approvedSettlementRequests.map((r: { id: string }) => r.id)).not.toContain(requestId);

      const refused = await as(s.b, request(app).post(`/debts/${s.participantId}/settlement-request`)).send({ amount: "5", accountId: s.b.accountId, categoryId: s.b.expenseCategoryId });
      expect(refused.status).toBe(400);
      expect(await moneySnapshot(s)).toBe(before);
    });

    it("keeps the hidden settlement on the related tab and both transactions readable", async () => {
      const { s, requestId } = await paidScenario();
      const row = await settlementRow(requestId);
      const read = async (user: Actor, id: string) => (await as(user, request(app).get(`/transactions/${id}`))).body.transaction;
      const before = await read(s.a, s.transactionId);
      expect(before.relatedSettlements).toHaveLength(1);
      const ownBefore = await Promise.all([[s.a, row.creditorTransactionId], [s.b, row.debtorTransactionId]].map(([user, id]) => read(user as Actor, id as string)));

      await as(s.a, request(app).delete(`/settlements/${requestId}`)).expect(200);

      const after = await read(s.a, s.transactionId);
      expect(after.relatedSettlements).toEqual(before.relatedSettlements);
      const ownAfter = await Promise.all([[s.a, row.creditorTransactionId], [s.b, row.debtorTransactionId]].map(([user, id]) => read(user as Actor, id as string)));
      expect(ownAfter).toEqual(ownBefore);
    });

    it("answers 404 to a stranger on an applied settlement and changes nothing, then stays idempotent for the owner", async () => {
      const { s, requestId } = await paidScenario();
      const before = await moneySnapshot(s);
      expect((await as(s.c, request(app).delete(`/settlements/${requestId}`))).status).toBe(404);
      expect(await settlementRow(requestId)).toMatchObject({ hiddenByDebtorAt: null, hiddenByCreditorAt: null });
      expect((await participantRow(s)).status).toBe("paid");
      expect((await as(s.a, request(app).delete(`/settlements/${requestId}`))).status).toBe(200);
      expect((await as(s.a, request(app).delete(`/settlements/${requestId}`))).status).toBe(200);
      expect(await moneySnapshot(s)).toBe(before);
    });

    it("hides a legacy approved row that was never applied without changing anything, and refuses to reverse it", async () => {
      const s = await scenario();
      const artifact = await prisma.settlementRequest.create({
        data: {
          sharedExpenseParticipantId: s.participantId,
          debtorUserId: s.b.user.id,
          creditorUserId: s.a.user.id,
          amount: 10,
          status: "approved",
          approvedAt: new Date(),
          debtorAccountId: s.b.accountId,
          debtorCategoryId: s.b.expenseCategoryId
        }
      });
      const before = await moneySnapshot(s);

      expect((await reversalPost(s.a, artifact.id, false)).status).toBe(409);
      expect((await reversalPost(s.b, artifact.id, false)).status).toBe(409);
      expect(await prisma.settlementReversal.count({ where: { settlementRequestId: artifact.id } })).toBe(0);
      expect((await as(s.a, request(app).delete(`/settlements/${artifact.id}`))).status).toBe(200);
      expect(await settlementRow(artifact.id)).toMatchObject({ status: "approved", hiddenByCreditorAt: expect.any(Date) });
      expect((await participantRow(s)).paidAmount.toFixed()).toBe("0");
      expect(await moneySnapshot(s)).toBe(before);
    });

    it("answers 404 to a stranger and 409 to a pending request, changing nothing", async () => {
      const s = await scenario();
      const pendingId = await requestSettlement(s, "10");
      const before = JSON.stringify(await prisma.settlementRequest.findMany({ orderBy: { id: "asc" } }));
      expect((await as(s.a, request(app).delete(`/settlements/${pendingId}`))).status).toBe(409);
      expect((await as(s.b, request(app).delete(`/settlements/${pendingId}`))).status).toBe(409);
      expect((await as(s.c, request(app).delete(`/settlements/${pendingId}`))).status).toBe(404);
      expect(JSON.stringify(await prisma.settlementRequest.findMany({ orderBy: { id: "asc" } }))).toBe(before);
    });
  });

  describe("reversal request", () => {
    it("changes nothing financial, notifies the counterparty without ids, and a hidden row becomes visible again", async () => {
      const { s, requestId } = await paidScenario();
      await as(s.a, request(app).delete(`/settlements/${requestId}`)).expect(200);
      const before = await moneySnapshot(s);

      const res = await reversalPost(s.b, requestId, true);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const stored = await attempt(res.body.reversal.id);
      expect(stored).toMatchObject({ status: "requested", openSlot: requestId, requestedByUserId: s.b.user.id, counterpartyUserId: s.a.user.id, requesterIsDebtor: true, debtorRemovesTransaction: true, creditorRemovesTransaction: false });
      expect(stored.debtorConsentTxUpdatedAt).not.toBeNull();
      expect(await moneySnapshot(s)).toBe(before);
      expect(await settlementRow(requestId)).toMatchObject({ status: "approved", hiddenByCreditorAt: null, hiddenByDebtorAt: null });
      expect((await participantRow(s)).status).toBe("paid");

      const note = await prisma.notification.findFirstOrThrow({ where: { userId: s.a.user.id, type: "settlement_reversal_requested" } });
      expect(note.message).toContain("Nothing changes until you approve");
      expect(note.message).not.toMatch(/c[a-z0-9]{24}/);
      expect(note.metadata).toMatchObject({ sharedExpenseId: s.sharedExpenseId, participantId: s.participantId, reversalId: stored.id });

      const view = await debtsOf(s.a);
      expect(view.reversalRequests.map((r: { id: string }) => r.id)).toEqual([stored.id]);
      expect(view.reversalRequests[0]).not.toHaveProperty("debtorOutcome");
      expect(nestedRows([...view.owedToMe, ...view.settledDebts]).find((r) => r.id === requestId)?.reversals).toHaveLength(1);

      expect((await as(s.a, request(app).delete(`/settlements/${requestId}`))).status).toBe(409);
      expect((await reversalPost(s.a, requestId, false)).status).toBe(409);
      expect((await reversalPost(s.b, requestId, false)).status).toBe(409);
    });

    it("refuses wrong roles and strangers with 404 and rejects non-applied settlements", async () => {
      const { s, requestId } = await paidScenario();
      const made = await reversalPost(s.b, requestId, false);
      const id = made.body.reversal.id as string;
      const snapshot = JSON.stringify(await attempt(id));
      expect((await decide(s.b, id, "approve")).status).toBe(404);
      expect((await decide(s.a, id, "cancel")).status).toBe(404);
      expect((await decide(s.b, id, "reject")).status).toBe(404);
      for (const action of ["approve", "reject", "cancel"] as const) expect((await decide(s.c, id, action)).status).toBe(404);
      expect((await reversalPost(s.c, requestId, false)).status).toBe(404);
      expect((await as(s.c, request(app).get("/settlement-reversals"))).body.reversals).toEqual([]);
      expect(JSON.stringify(await attempt(id))).toBe(snapshot);
    });

    it("rejects an invalid body and a pending, rejected or reversed settlement", async () => {
      const s = await scenario();
      const pendingId = await requestSettlement(s, "10");
      expect((await reversalPost(s.b, pendingId, false)).status).toBe(409);
      expect((await as(s.b, request(app).post(`/settlements/${pendingId}/reversal`)).send({})).status).toBe(400);
      await as(s.a, request(app).post(`/settlements/${pendingId}/reject`)).expect(200);
      expect((await reversalPost(s.b, pendingId, false)).status).toBe(409);
    });
  });

  describe("reversal decisions", () => {
    it("reject and cancel leave the settlement approved, record actor and time, and notify the other party", async () => {
      const { s, requestId } = await paidScenario();
      const first = (await reversalPost(s.b, requestId, false)).body.reversal.id as string;
      expect((await decide(s.a, first, "reject")).status).toBe(200);
      expect(await attempt(first)).toMatchObject({ status: "rejected", resolvedByUserId: s.a.user.id, openSlot: null });
      expect((await decide(s.a, first, "reject")).status).toBe(409);
      expect((await decide(s.b, first, "cancel")).status).toBe(409);
      expect(await settlementRow(requestId)).toMatchObject({ status: "approved" });
      expect((await participantRow(s)).status).toBe("paid");

      const second = (await reversalPost(s.a, requestId, false)).body.reversal.id as string;
      expect((await decide(s.a, second, "cancel")).status).toBe(200);
      expect(await attempt(second)).toMatchObject({ status: "cancelled", resolvedByUserId: s.a.user.id });
      expect(await prisma.settlementReversal.count({ where: { settlementRequestId: requestId } })).toBe(2);
      for (const [userId, type] of [[s.b.user.id, "settlement_reversal_rejected"], [s.b.user.id, "settlement_reversal_cancelled"]] as const) {
        expect(await prisma.notification.count({ where: { userId, type } })).toBe(1);
      }
    });

    it("approval with both consents reverses the debt, removes both transactions and leaves unrelated data and balances intact", async () => {
      const { s, requestId } = await paidScenario();
      const row = await settlementRow(requestId);
      const unrelated = await as(s.b, request(app).post("/transactions")).send({ name: "Coffee", amount: "3", type: "expense", date: "2024-02-01", accountId: s.b.accountId, categoryId: s.b.expenseCategoryId });
      expect(unrelated.status).toBe(201);
      const accountsBefore = await Promise.all([s.a, s.b].map(async (u) => (await as(u, request(app).get("/accounts"))).body.accounts.map((a: any) => a.currentBalance ?? a.balance))); // eslint-disable-line @typescript-eslint/no-explicit-any
      const txCount = await prisma.transaction.count({ where: { userId: { in: [s.a.user.id, s.b.user.id] } } });

      const id = (await reversalPost(s.b, requestId, true)).body.reversal.id as string;
      const res = await decide(s.a, id, "approve", { removeMyTransaction: true, ownTransactionUpdatedAt: await txUpdatedAt(row.creditorTransactionId!) });
      expect(res.status, JSON.stringify(res.body)).toBe(200);

      expect(await settlementRow(requestId)).toMatchObject({ status: "reversed" });
      expect(Number((await participantRow(s)).paidAmount)).toBe(0);
      expect((await participantRow(s)).status).toBe("pending");
      expect((await expenseRow(s))!.status).toBe("open");
      expect(await attempt(id)).toMatchObject({ status: "approved", debtorOutcome: "removed", creditorOutcome: "removed", removedDebtorTransactionId: row.debtorTransactionId, removedCreditorTransactionId: row.creditorTransactionId, openSlot: null });
      expect(await prisma.transaction.count({ where: { id: { in: [row.debtorTransactionId!, row.creditorTransactionId!] } } })).toBe(0);
      expect(await prisma.transaction.count({ where: { userId: { in: [s.a.user.id, s.b.user.id] } } })).toBe(txCount - 2);
      expect(await prisma.transactionCorrection.count({ where: { transactionId: { in: [row.debtorTransactionId!, row.creditorTransactionId!] }, action: "delete" } })).toBe(2);
      expect(await prisma.transaction.findUnique({ where: { id: unrelated.body.transaction.id } })).not.toBeNull();
      expect(await prisma.transaction.findUnique({ where: { id: s.transactionId } })).not.toBeNull();
      expect(res.body.reversal).toMatchObject({ ownOutcome: "removed", status: "approved" });
      expect(res.body.reversal).not.toHaveProperty("creditorOutcome");
      expect(res.body.reversal).not.toHaveProperty("debtorOutcome");
      expect(JSON.stringify(res.body)).not.toContain("hiddenBy");
      expect(res.body.debt).toMatchObject({ status: "pending" });

      const accountsAfter = await Promise.all([s.a, s.b].map(async (u) => (await as(u, request(app).get("/accounts"))).body.accounts));
      expect(accountsAfter[0]).toHaveLength(accountsBefore[0]!.length);
      const note = await prisma.notification.findFirstOrThrow({ where: { userId: s.b.user.id, type: "settlement_reversal_approved" } });
      expect(note.message).toContain("Your transaction for this settlement was removed.");
      expect(note.message).not.toMatch(/c[a-z0-9]{24}/);

      expect((await decide(s.a, id, "approve")).status).toBe(409);
      const again = await requestSettlement(s, "40");
      expect((await approve(s, again)).status).toBe(200);
      expect((await participantRow(s)).status).toBe("paid");

      const debtorHistory = nestedRows((await debtsOf(s.b)).iOwe.concat((await debtsOf(s.b)).settledDebts));
      expect(debtorHistory.find((r) => r.id === requestId)).toMatchObject({ status: "reversed" });
    });

    it("keeps both transactions without consent and restores the debt anyway", async () => {
      const { s, requestId } = await paidScenario();
      const row = await settlementRow(requestId);
      const before = await moneySnapshot(s);
      const id = (await reversalPost(s.b, requestId, false)).body.reversal.id as string;
      const res = await decide(s.a, id, "approve", { removeMyTransaction: false });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(await attempt(id)).toMatchObject({ debtorOutcome: "kept", debtorKeepReason: "not_consented", creditorOutcome: "kept", creditorKeepReason: "not_consented" });
      expect(res.body.message).toContain("Delete or adjust it yourself");
      expect(await moneySnapshot(s)).toBe(before);
      expect(await prisma.transaction.count({ where: { id: { in: [row.debtorTransactionId!, row.creditorTransactionId!] } } })).toBe(2);
      expect((await participantRow(s)).status).toBe("pending");
    });

    it.each([
      ["corrected", async (s: Scenario, row: { debtorTransactionId: string | null }) => {
        await as(s.b, request(app).put(`/transactions/${row.debtorTransactionId}`)).send({ amount: "41" }).expect(200);
      }],
      ["modified_after_consent", async (s: Scenario, row: { debtorTransactionId: string | null }) => {
        await as(s.b, request(app).put(`/transactions/${row.debtorTransactionId}`)).send({ notes: "mine" }).expect(200);
      }],
      ["category_changed", async (s: Scenario, row: { debtorTransactionId: string | null }) => {
        const other = await as(s.b, request(app).post("/categories")).send({ name: "Other", type: "expense" });
        await as(s.b, request(app).put(`/transactions/${row.debtorTransactionId}`)).send({ categoryId: other.body.category.id }).expect(200);
      }],
      // A settlement record can no longer be shared through the API; older ones may already be.
      ["shared_expense_attached", async (s: Scenario, row: { debtorTransactionId: string | null }) => {
        await prisma.sharedExpense.create({ data: { ownerUserId: s.b.user.id, transactionId: row.debtorTransactionId!, title: "Reshare", totalAmount: 5 } });
      }]
    ] as const)("keeps an edited requester transaction with reason %s while the other side is still removed", async (reason, mutate) => {
      const { s, requestId } = await paidScenario();
      const row = await settlementRow(requestId);
      const id = (await reversalPost(s.b, requestId, true)).body.reversal.id as string;
      await mutate(s, row);
      const res = await decide(s.a, id, "approve", { removeMyTransaction: true, ownTransactionUpdatedAt: await txUpdatedAt(row.creditorTransactionId!) });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const stored = await attempt(id);
      expect(stored).toMatchObject({ debtorOutcome: "kept", debtorKeepReason: reason, creditorOutcome: "removed" });
      expect(await prisma.transaction.findUnique({ where: { id: row.debtorTransactionId! } })).not.toBeNull();
      expect(await prisma.transaction.findUnique({ where: { id: row.creditorTransactionId! } })).toBeNull();
      const note = await prisma.notification.findFirstOrThrow({ where: { userId: s.b.user.id, type: "settlement_reversal_approved" } });
      expect(note.message).toContain("was kept because");
      expect(note.message).toContain("Delete or adjust it yourself");
    });

    it("keeps a side with relation_missing when both ids are set but the relation pair is gone", async () => {
      const { s, requestId } = await paidScenario();
      const row = await settlementRow(requestId);
      const id = (await reversalPost(s.b, requestId, true)).body.reversal.id as string;
      await prisma.transactionRelation.deleteMany({ where: { transactionId: { in: [row.debtorTransactionId!, row.creditorTransactionId!] } } });
      const res = await decide(s.a, id, "approve", { removeMyTransaction: true, ownTransactionUpdatedAt: await txUpdatedAt(row.creditorTransactionId!) });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(await attempt(id)).toMatchObject({ debtorOutcome: "kept", debtorKeepReason: "relation_missing", creditorOutcome: "kept", creditorKeepReason: "relation_missing" });
    });

    it("removes this side when the other side deleted its transaction first, reporting already_deleted for that side", async () => {
      const { s, requestId } = await paidScenario();
      const row = await settlementRow(requestId);
      await as(s.b, request(app).delete(`/transactions/${row.debtorTransactionId}`)).expect(204);
      const id = (await reversalPost(s.a, requestId, true)).body.reversal.id as string;
      const res = await decide(s.b, id, "approve", { removeMyTransaction: false });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(await attempt(id)).toMatchObject({ debtorOutcome: "already_deleted", creditorOutcome: "removed" });
      expect(await prisma.transaction.findUnique({ where: { id: row.creditorTransactionId! } })).toBeNull();
      expect(res.body.reversal.ownOutcome).toBe("already_deleted");
    });

    it("reverses a settlement whose transactions were both deleted afterwards, changing no ledger data", async () => {
      const { s, requestId } = await paidScenario();
      const row = await settlementRow(requestId);
      await as(s.b, request(app).delete(`/transactions/${row.debtorTransactionId}`)).expect(204);
      await as(s.a, request(app).delete(`/transactions/${row.creditorTransactionId}`)).expect(204);
      const afterDeletes = await moneySnapshot(s);
      expect(await settlementRow(requestId)).toMatchObject({ debtorTransactionId: null, creditorTransactionId: null, linkedTransactionDeletedAt: expect.any(Date) });

      const id = (await reversalPost(s.b, requestId, false)).body.reversal.id as string;
      const res = await decide(s.a, id, "approve", { removeMyTransaction: false });

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(await attempt(id)).toMatchObject({ debtorOutcome: "already_deleted", creditorOutcome: "already_deleted" });
      expect((await participantRow(s)).status).toBe("pending");
      expect(await moneySnapshot(s)).toBe(afterDeletes);
    });

    it("refuses a reversal request when the amount exceeds what is recorded as paid, creating no attempt", async () => {
      const { s, requestId } = await paidScenario();
      await prisma.sharedExpenseParticipant.update({ where: { id: s.participantId }, data: { paidAmount: 10 } });
      expect((await reversalPost(s.b, requestId, false)).status).toBe(409);
      expect(await prisma.settlementReversal.count({ where: { settlementRequestId: requestId } })).toBe(0);
      expect((await participantRow(s)).paidAmount.toFixed()).toBe("10");
    });

    it("reverses a direct settlement without touching any transaction", async () => {
      const s = await scenario();
      await as(s.a, request(app).post(`/debts/${s.participantId}/settle`)).send({}).expect(200);
      const direct = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: s.participantId, status: "approved" } });
      const before = await moneySnapshot(s);
      const id = (await reversalPost(s.b, direct.id, true)).body.reversal.id as string;
      const res = await decide(s.a, id, "approve", { removeMyTransaction: true, ownTransactionUpdatedAt: new Date().toISOString() });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(await attempt(id)).toMatchObject({ debtorOutcome: "not_applicable", creditorOutcome: "not_applicable" });
      expect(await moneySnapshot(s)).toBe(before);
      expect((await participantRow(s)).status).toBe("pending");
    });

    it("reverses a partial settlement by its own amount only and makes the share editable again", async () => {
      const s = await scenario();
      const first = await requestSettlement(s, "10");
      await approve(s, first).expect(200);
      const second = await requestSettlement(s, "15");
      await approve(s, second).expect(200);
      expect(Number((await participantRow(s)).paidAmount)).toBe(25);
      const id = (await reversalPost(s.b, first, false)).body.reversal.id as string;
      expect((await decide(s.a, id, "approve", { removeMyTransaction: false })).status).toBe(200);
      expect(Number((await participantRow(s)).paidAmount)).toBe(15);
      expect((await participantRow(s)).status).toBe("partial");

      const id2 = (await reversalPost(s.a, second, false)).body.reversal.id as string;
      expect((await decide(s.b, id2, "approve", { removeMyTransaction: false })).status).toBe(200);
      expect((await participantRow(s)).status).toBe("pending");
      const edit = await confirmed((confirm) => as(s.a, request(app).put(`/transactions/${s.transactionId}`)).send({ sharedExpense: { enabled: true, participants: [{ userId: s.b.user.id, share: "30" }] }, confirm }));
      expect(edit.status, JSON.stringify(edit.body)).toBe(200);
      expect(Number((await participantRow(s)).shareAmount)).toBe(30);
    });

    it("requires the shown transaction version when consenting and rejects invalid bodies", async () => {
      const { s, requestId } = await paidScenario();
      const id = (await reversalPost(s.b, requestId, false)).body.reversal.id as string;
      expect((await decide(s.a, id, "approve", { removeMyTransaction: true })).status).toBe(400);
      expect((await as(s.a, request(app).post(`/settlement-reversals/${id}/approve`)).send({})).status).toBe(400);
      expect((await attempt(id)).status).toBe("requested");
    });
  });

  describe("concurrency", () => {
    it("lets exactly one of two simultaneous requests open an attempt", async () => {
      const { s, requestId } = await paidScenario();
      const results = await Promise.all([reversalPost(s.b, requestId, false), reversalPost(s.a, requestId, false)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await prisma.settlementReversal.count({ where: { settlementRequestId: requestId, status: "requested" } })).toBe(1);
    });

    it("lets exactly one of two simultaneous approvals win", async () => {
      const { s, requestId } = await paidScenario();
      const id = (await reversalPost(s.b, requestId, false)).body.reversal.id as string;
      const results = await Promise.all([decide(s.a, id, "approve"), decide(s.a, id, "approve")]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(1);
      expect(Number((await participantRow(s)).paidAmount)).toBe(0);
    });

    it.each([0, 1, 2])("keeps paidAmount equal to the applied settlements when a reversal approval races a payment approval, round %i", async () => {
      const s = await scenario();
      const firstId = await requestSettlement(s, "10");
      expect((await approve(s, firstId)).status).toBe(200);
      const secondId = await requestSettlement(s, "20");
      const id = (await reversalPost(s.b, firstId, false)).body.reversal.id as string;

      const [reversed, approved] = await Promise.all([decide(s.a, id, "approve"), approve(s, secondId)]);

      for (const status of [reversed.status, approved.status]) expect([200, 409]).toContain(status);
      expect([reversed.status, approved.status].some((status) => status === 200)).toBe(true);
      const applied = await prisma.settlementRequest.findMany({ where: { sharedExpenseParticipantId: s.participantId, status: "approved" } });
      expect(Number((await participantRow(s)).paidAmount)).toBe(applied.reduce((total, row) => total + Number(row.amount), 0));
    });

    it.each([0, 1, 2])("never leaves approve and cancel both effective, round %i", async () => {
      const { s, requestId } = await paidScenario();
      const id = (await reversalPost(s.b, requestId, false)).body.reversal.id as string;
      const [approved, cancelled] = await Promise.all([decide(s.a, id, "approve"), decide(s.b, id, "cancel")]);
      expect([approved.status, cancelled.status].filter((status) => status === 200)).toHaveLength(1);
      const stored = await attempt(id);
      expect(["approved", "cancelled"]).toContain(stored.status);
      expect((await settlementRow(requestId)).status).toBe(stored.status === "approved" ? "reversed" : "approved");
    });

    it.each([0, 1, 2])("never leaves an approved attempt on a deleted settlement when approval races the expense delete, round %i", async () => {
      const { s, requestId } = await paidScenario();
      const id = (await reversalPost(s.b, requestId, false)).body.reversal.id as string;
      const [approved, deleted] = await Promise.all([decide(s.a, id, "approve"), as(s.a, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`))]);
      expect([200, 404, 409]).toContain(approved.status);
      expect([204, 409]).toContain(deleted.status);
      const stored = await attempt(id);
      expect(stored.status).not.toBe("requested");
      expect(stored.openSlot).toBeNull();
      if (deleted.status === 204) {
        expect(stored.settlementRequestId).toBeNull();
        if (approved.status !== 200) expect(stored.status).toBe("voided");
      }
    });
  });

  describe("audit survival", () => {
    it("keeps approved and open attempts when the owner deletes a paid expense, still listing both for both parties", async () => {
      const { s, requestId } = await paidScenario();
      const approvedId = (await reversalPost(s.b, requestId, false)).body.reversal.id as string;
      expect((await decide(s.a, approvedId, "approve")).status).toBe(200);
      const again = await requestSettlement(s, "40");
      expect((await approve(s, again)).status).toBe(200);
      const openId = (await reversalPost(s.b, again, false)).body.reversal.id as string;

      expect((await confirmed((confirm) => as(s.a, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`).query(confirm ? { confirm } : {})))).status).toBe(204);

      expect(await attempt(approvedId)).toMatchObject({ status: "approved", settlementRequestId: expect.any(String) });
      expect(await attempt(openId)).toMatchObject({ status: "requested", settlementRequestId: again });
      for (const user of [s.a, s.b]) {
        const list = await as(user, request(app).get("/settlement-reversals"));
        expect(list.body.reversals.map((r: { id: string }) => r.id).sort()).toEqual([approvedId, openId].sort());
      }
      expect((await as(s.a, request(app).get("/settlement-reversals").query({ status: "voided" }))).body.reversals).toHaveLength(0);
      expect((await as(s.c, request(app).get("/settlement-reversals"))).body.reversals).toEqual([]);
    });
  });

  describe("/v1 and MCP", () => {
    async function keys(u: Actor, allowWrite = true) {
      const key = (await as(u, request(app).post("/users/me/api-keys")).send({ name: "k", allowWrite, lifetime: "1m" })).body.key as string;
      const client = new Client({ name: "test", version: "1.0.0" });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
      return { key, client };
    }
    const v1 = (key: string, method: "get" | "post", path: string, body?: object) => {
      const req = request(app)[method](`/v1${path}`).set("Authorization", `Bearer ${key}`);
      return method === "get" ? req : req.send(body ?? {});
    };
    const callTool = async (client: Client, name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: args }).catch((error) => ({ isError: true, content: [{ text: String(error) }] }))) as { isError?: boolean; structuredContent?: any; content: { text: string }[] }; // eslint-disable-line @typescript-eslint/no-explicit-any

    it("lets only a write key withdraw through /v1, and MCP then finds the request resolved", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");
      const [debtor, debtorRead] = [await keys(s.b), await keys(s.b, false)];

      expect((await v1(debtorRead.key, "post", `/settlements/${requestId}/withdraw`)).status).toBe(403);
      expect((await settlementRow(requestId)).status).toBe("pending");
      expect((await v1(debtor.key, "post", `/settlements/${requestId}/withdraw`)).status).toBe(200);

      const again = await callTool(debtor.client, "withdraw_settlement", { id: requestId });
      expect(again.isError).toBe(true);
      expect(again.content[0]!.text).toContain("already resolved");
    });

    it("runs the whole reversal flow through /v1 with scopes, audit names and 404 for the wrong party", async () => {
      const { s, requestId } = await paidScenario();
      const [debtor, creditor, creditorRead, stranger] = [await keys(s.b), await keys(s.a), await keys(s.a, false), await keys(s.c)];

      vi.mocked(auditLog).mockClear();
      expect((await v1(creditorRead.key, "post", `/settlements/${requestId}/reversal`, { removeMyTransaction: false })).status).toBe(403);
      expect((await v1(stranger.key, "post", `/settlements/${requestId}/reversal`, { removeMyTransaction: false })).status).toBe(404);
      const made = await v1(debtor.key, "post", `/settlements/${requestId}/reversal`, { removeMyTransaction: false });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "settlementReversal.request", userId: s.b.user.id, status: 201 }));
      const id = made.body.reversal.id as string;

      expect((await v1(debtor.key, "post", `/settlement-reversals/${id}/approve`, { removeMyTransaction: false })).status).toBe(404);
      expect((await v1(creditor.key, "post", `/settlement-reversals/${id}/cancel`)).status).toBe(404);
      expect((await v1(creditorRead.key, "post", `/settlement-reversals/${id}/approve`, { removeMyTransaction: false })).status).toBe(403);
      expect((await v1(creditorRead.key, "get", "/settlement-reversals")).body.reversals).toHaveLength(1);
      expect((await v1(stranger.key, "get", "/settlement-reversals")).body.reversals).toEqual([]);

      vi.mocked(auditLog).mockClear();
      const approved = await v1(creditor.key, "post", `/settlement-reversals/${id}/approve`, { removeMyTransaction: false });
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "settlementReversal.approve", userId: s.a.user.id, status: 200 }));
      expect((await settlementRow(requestId)).status).toBe("reversed");
    });

    it("exposes the reversal tools with correct annotations and the same outcomes through MCP", async () => {
      const { s, requestId } = await paidScenario();
      const [debtor, creditor, creditorRead, stranger] = [await keys(s.b), await keys(s.a), await keys(s.a, false), await keys(s.c)];
      const writeTools = (await creditor.client.listTools()).tools;
      const readTools = (await creditorRead.client.listTools()).tools.map((t) => t.name);
      expect(readTools).toContain("list_settlement_reversals");
      for (const name of ["request_settlement_reversal", "approve_settlement_reversal", "reject_settlement_reversal", "cancel_settlement_reversal"]) {
        expect(readTools).not.toContain(name);
        expect(writeTools.map((t) => t.name)).toContain(name);
      }
      for (const name of ["approve_settlement_reversal", "reject_settlement_reversal", "cancel_settlement_reversal", "delete_settlement"]) {
        expect(writeTools.find((t) => t.name === name)!.annotations).toMatchObject({ destructiveHint: true });
      }
      expect(writeTools.find((t) => t.name === "request_settlement_reversal")!.annotations).toMatchObject({ destructiveHint: true });
      expect(writeTools.find((t) => t.name === "list_settlement_reversals")!.annotations).toMatchObject({ readOnlyHint: true });

      expect((await callTool(stranger.client, "request_settlement_reversal", { id: requestId, removeMyTransaction: false })).isError).toBe(true);
      const made = await callTool(debtor.client, "request_settlement_reversal", { id: requestId, removeMyTransaction: false });
      expect(made.isError, JSON.stringify(made)).toBeFalsy();
      const id = made.structuredContent.reversal.id as string;
      expect((await callTool(debtor.client, "approve_settlement_reversal", { id, removeMyTransaction: false })).isError).toBe(true);
      expect((await callTool(creditor.client, "cancel_settlement_reversal", { id })).isError).toBe(true);
      const listed = await callTool(creditorRead.client, "list_settlement_reversals", {});
      expect(listed.structuredContent.reversals.map((r: { id: string }) => r.id)).toEqual([id]);
      expect((await callTool(stranger.client, "list_settlement_reversals", {})).structuredContent.reversals).toEqual([]);

      vi.mocked(auditLog).mockClear();
      const approved = await callTool(creditor.client, "approve_settlement_reversal", { id, removeMyTransaction: false });
      expect(approved.isError, JSON.stringify(approved)).toBeFalsy();
      expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.approve_settlement_reversal", userId: s.a.user.id }));
      expect((await settlementRow(requestId)).status).toBe("reversed");
      expect((await callTool(creditor.client, "delete_settlement", { id: requestId })).structuredContent).toMatchObject({ hidden: true });
      const ids = async (client: Client) => JSON.stringify((await callTool(client, "list_debts", {})).structuredContent);
      expect(await ids(creditor.client)).not.toContain(requestId);
      expect(await ids(debtor.client)).toContain(requestId);
    });
  });

  describe("withdraw", () => {
    const withdraw = (u: Pick<Actor, "token">, id: string) => as(u, request(app).post(`/settlements/${id}/withdraw`));
    const inboxOf = (u: Actor) => prisma.notification.count({ where: { userId: u.user.id, type: "settlement_withdrawn" } });

    it("is for the sender only, writes no money and frees the amount at once", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");
      const before = await moneySnapshot(s);

      expect((await withdraw(s.a, requestId)).status).toBe(404);
      expect((await withdraw(s.c, requestId)).status).toBe(404);
      expect((await withdraw(s.b, "missing")).status).toBe(404);
      expect((await settlementRow(requestId)).status).toBe("pending");

      const res = await withdraw(s.b, requestId);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.settlementRequest).toMatchObject({ status: "withdrawn" });
      expect(res.body.settlementRequest.creditorAccountId).toBeUndefined();
      expect(await moneySnapshot(s)).toBe(before);
      expect((await participantRow(s)).paidAmount.toString()).toBe("0");
      expect(await inboxOf(s.a)).toBe(1);
      expect((await withdraw(s.b, requestId)).status).toBe(409);
      expect((await approve(s, requestId)).status).toBe(409);
      expect((await as(s.a, request(app).post(`/settlements/${requestId}/reject`))).status).toBe(409);
      expect(await inboxOf(s.a)).toBe(1);
      await requestSettlement(s, "40");
    });

    it("unblocks a request whose source category was deleted and account archived", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");
      const removed = await as(s.b, request(app).delete(`/categories/${s.b.expenseCategoryId}`));
      expect(removed.status, JSON.stringify(removed.body)).toBeLessThan(300);
      await prisma.account.update({ where: { id: s.b.accountId }, data: { isArchived: true } });
      expect((await approve(s, requestId)).status).toBe(400);

      expect((await withdraw(s.b, requestId)).status).toBe(200);
      expect((await settlementRow(requestId)).status).toBe("withdrawn");
    });

    it.each(["approve", "reject"] as const)("lets only one of withdraw and %s win", async (action) => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");
      const [withdrawn, decided] = await Promise.all([
        withdraw(s.b, requestId),
        action === "approve" ? approve(s, requestId) : as(s.a, request(app).post(`/settlements/${requestId}/reject`))
      ]);

      expect([withdrawn.status, decided.status].sort()).toEqual([200, 409]);
      const won = withdrawn.status === 200;
      expect((await settlementRow(requestId)).status).toBe(won ? "withdrawn" : action === "approve" ? "approved" : "rejected");
      const paid = !won && action === "approve";
      expect(await prisma.transaction.count({ where: { userId: s.b.user.id } })).toBe(paid ? 1 : 0);
      expect((await participantRow(s)).paidAmount.toString()).toBe(paid ? "40" : "0");
      expect(await inboxOf(s.a)).toBe(won ? 1 : 0);
    });
  });
});
