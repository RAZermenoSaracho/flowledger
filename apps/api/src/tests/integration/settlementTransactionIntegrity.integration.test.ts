import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test (needs Docker, see CLAUDE.local.md): approving a settlement request automatically creates
// exactly one debtor expense and one creditor income, atomically, duplicate-safely, with a privacy-respecting preview.
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 240_000 });

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

const SECRET_ACCOUNT = "B-PRIVATE-ACCOUNT-NAME";
const SECRET_CATEGORY = "B-PRIVATE-CATEGORY-NAME";

type Actor = Awaited<ReturnType<typeof createAuthedUser>> & {
  accountId: string;
  accountName: string;
  expenseCategoryId: string;
  incomeCategoryId: string;
  readKey: string;
  writeKey: string;
};

const as = (u: Pick<Actor, "token">, req: request.Test) => req.set("Authorization", `Bearer ${u.token}`);
const withKey = (key: string, req: request.Test) => req.set("Authorization", `Bearer ${key}`);

async function mintKey(token: string, allowWrite: boolean) {
  const res = await request(app).post("/users/me/api-keys").set("Authorization", `Bearer ${token}`).send({ name: "k", allowWrite });
  expect(res.status).toBe(201);
  return res.body.key as string;
}

async function actor(accountName: string, expenseName = "Spend"): Promise<Actor> {
  const user = await createAuthedUser(app);
  const [account, expense, income] = await Promise.all([
    as(user, request(app).post("/accounts")).send({ name: accountName, type: "cash", initialBalance: "1000" }),
    as(user, request(app).post("/categories")).send({ name: expenseName, type: "expense" }),
    as(user, request(app).post("/categories")).send({ name: "Earn", type: "income" })
  ]);
  return {
    ...user,
    accountId: account.body.account.id,
    accountName,
    expenseCategoryId: expense.body.category.id,
    incomeCategoryId: income.body.category.id,
    readKey: await mintKey(user.token, false),
    writeKey: await mintKey(user.token, true)
  };
}

interface Scenario {
  a: Actor;
  b: Actor;
  c: Actor;
  participantId: string;
  sharedExpenseId: string;
}

/** A (creditor) shares a 100 expense with B (debtor, share 40); B accepts; C is a stranger. B's account and category have secret names. */
async function scenario(): Promise<Scenario> {
  const [a, b, c] = [await actor("A-Checking"), await actor(SECRET_ACCOUNT, SECRET_CATEGORY), await actor("C-Checking")];
  const tx = await as(a, request(app).post("/transactions")).send({
    name: "Dinner", amount: "100", type: "expense", date: "2024-01-15", accountId: a.accountId, categoryId: a.expenseCategoryId
  });
  expect(tx.status).toBe(201);
  const transactionId = tx.body.transaction.id as string;
  const shared = await as(a, request(app).put(`/transactions/${transactionId}`)).send({
    sharedExpense: { enabled: true, title: "Dinner split", participants: [{ userId: b.user.id, share: "40" }] }
  });
  expect(shared.status, JSON.stringify(shared.body)).toBe(200);
  const row = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: b.user.id, sharedExpense: { transactionId } } });
  expect((await as(b, request(app).post(`/shared-expenses/${row.sharedExpenseId}/accept`))).status).toBe(200);
  return { a, b, c, participantId: row.id, sharedExpenseId: row.sharedExpenseId };
}

async function requestSettlement(s: Scenario, amount: string) {
  const res = await as(s.b, request(app).post(`/debts/${s.participantId}/settlement-request`)).send({
    amount, accountId: s.b.accountId, categoryId: s.b.expenseCategoryId
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.settlementRequest.id as string;
}

const approvalBody = (s: Scenario) => ({ accountId: s.a.accountId, categoryId: s.a.incomeCategoryId });
const approve = (s: Scenario, requestId: string) =>
  as(s.a, request(app).post(`/settlements/${requestId}/approve`)).send(approvalBody(s));

const settlementTransactions = (s: Scenario) =>
  prisma.transaction.findMany({ where: { userId: { in: [s.a.user.id, s.b.user.id] }, name: { startsWith: "Settlement:" } } });
const relationCount = (s: Scenario) =>
  prisma.transactionRelation.count({
    where: { relationType: "settlement_payment", transaction: { userId: { in: [s.a.user.id, s.b.user.id] } } }
  });

const PRIVATE_DEBTOR_FIELDS = ["debtorAccountId", "debtorAccountAmount", "debtorCategoryId", "debtorTransactionId"];
const PRIVATE_CREDITOR_FIELDS = ["creditorAccountId", "creditorCategoryId", "creditorTransactionId"];

describe("settlement transaction integrity", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
  }, 180_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  describe("approval", () => {
    it("creates exactly one correctly owned and linked transaction per party, updates the debt and settles the expense", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");

      const res = await approve(s, requestId);

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const txs = await settlementTransactions(s);
      expect(txs).toHaveLength(2);
      const expense = txs.find((t) => t.type === "expense")!;
      const income = txs.find((t) => t.type === "income")!;
      expect(expense).toMatchObject({ userId: s.b.user.id, accountId: s.b.accountId, categoryId: s.b.expenseCategoryId });
      expect(income).toMatchObject({ userId: s.a.user.id, accountId: s.a.accountId, categoryId: s.a.incomeCategoryId });
      expect(Number(expense.amount)).toBe(40);
      expect(Number(income.amount)).toBe(40);
      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: requestId } });
      expect(row).toMatchObject({ status: "approved", debtorTransactionId: expense.id, creditorTransactionId: income.id, creditorAccountId: s.a.accountId });
      expect(await relationCount(s)).toBe(2);
      expect(await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).toMatchObject({ status: "paid" });
      expect((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).paidAmount.toFixed()).toBe("40");
      expect(await prisma.sharedExpense.findUniqueOrThrow({ where: { id: s.sharedExpenseId } })).toMatchObject({ status: "settled" });
      expect(await prisma.notification.count({ where: { userId: s.b.user.id, type: "settlement_approved" } })).toBe(1);
    });

    it("answers 409 to a repeated approval and creates no further transactions", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");
      expect((await approve(s, requestId)).status).toBe(200);

      const again = await approve(s, requestId);

      expect(again.status).toBe(409);
      expect(again.body.message ?? again.body.error).toMatch(/already approved/i);
      expect(await settlementTransactions(s)).toHaveLength(2);
      expect(await relationCount(s)).toBe(2);
      expect((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).paidAmount.toFixed()).toBe("40");
    });

    it("lets only one of several concurrent approvals win and never duplicates transactions", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");

      const results = await Promise.all(Array.from({ length: 6 }, () => approve(s, requestId)));

      const statuses = results.map((r) => r.status).sort();
      expect(statuses.filter((code) => code === 200)).toHaveLength(1);
      expect(statuses.filter((code) => code !== 200).every((code) => code === 409), statuses.join()).toBe(true);
      expect(await settlementTransactions(s)).toHaveLength(2);
      expect((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).paidAmount.toFixed()).toBe("40");
      expect(await prisma.notification.count({ where: { userId: s.b.user.id, type: "settlement_approved" } })).toBe(1);
    });

    it("rolls back everything when ledger validation fails, leaving the request pending and actionable errors", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");

      const badCreditorAccount = await as(s.a, request(app).post(`/settlements/${requestId}/approve`)).send({
        accountId: s.b.accountId, categoryId: s.a.incomeCategoryId
      });
      expect(badCreditorAccount.status).toBe(400);

      await prisma.account.update({ where: { id: s.b.accountId }, data: { isArchived: true } });
      const debtorSide = await approve(s, requestId);
      expect(debtorSide.status).toBe(400);
      const message = String(debtorSide.body.message ?? debtorSide.body.error);
      expect(message).toMatch(/requester/i);
      expect(message).not.toContain(s.b.accountId);
      expect(message).not.toContain(SECRET_ACCOUNT);

      expect(await settlementTransactions(s)).toHaveLength(0);
      expect(await relationCount(s)).toBe(0);
      expect(await prisma.settlementRequest.findUniqueOrThrow({ where: { id: requestId } })).toMatchObject({ status: "pending", debtorTransactionId: null, creditorTransactionId: null });
      expect((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).paidAmount.toFixed()).toBe("0");
      expect(await prisma.notification.count({ where: { userId: s.b.user.id, type: "settlement_approved" } })).toBe(0);
    });

    it("fails with a requester message when the debtor's stored category was archived, creating nothing", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");
      await prisma.category.update({ where: { id: s.b.expenseCategoryId }, data: { isArchived: true } });

      const res = await approve(s, requestId);

      expect(res.status).toBe(400);
      expect(String(res.body.message ?? res.body.error)).toMatch(/expense category is no longer available/i);
      expect(await settlementTransactions(s)).toHaveLength(0);
    });

    it("sends the debtor only its own transaction id in the approval notification", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");
      expect((await approve(s, requestId)).status).toBe(200);

      const note = await prisma.notification.findFirstOrThrow({ where: { userId: s.b.user.id, type: "settlement_approved" } });
      const metadata = note.metadata as Record<string, unknown>;
      const expense = await prisma.transaction.findFirstOrThrow({ where: { userId: s.b.user.id, type: "expense", name: { startsWith: "Settlement:" } } });
      expect(metadata.debtorTransactionId).toBe(expense.id);
      expect(JSON.stringify(metadata)).not.toMatch(/creditor(Transaction|Account|Category)/);
    });

    it.each([0, 1, 2])("leaves a consistent state when reject races approve, round %i", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");

      const [approved, rejected] = await Promise.all([
        approve(s, requestId),
        as(s.a, request(app).post(`/settlements/${requestId}/reject`))
      ]);

      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: requestId } });
      const txs = await settlementTransactions(s);
      if (row.status === "approved") {
        expect([approved.status, rejected.status]).toEqual([200, 409]);
        expect(txs).toHaveLength(2);
        expect((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).paidAmount.toFixed()).toBe("40");
      } else {
        expect(row.status).toBe("rejected");
        expect(rejected.status).toBe(200);
        expect([404, 409]).toContain(approved.status);
        expect(txs).toHaveLength(0);
        expect((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).paidAmount.toFixed()).toBe("0");
      }
    });

    it("keeps non-creditors out with 404", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");
      expect((await as(s.b, request(app).post(`/settlements/${requestId}/approve`)).send({ accountId: s.b.accountId, categoryId: s.b.incomeCategoryId })).status).toBe(404);
      expect((await as(s.c, request(app).post(`/settlements/${requestId}/approve`)).send({ accountId: s.c.accountId, categoryId: s.c.incomeCategoryId })).status).toBe(404);
      expect(await settlementTransactions(s)).toHaveLength(0);
    });

    it("applies batch approvals independently, reporting each entry and leaving consistent state", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "40");

      const res = await as(s.a, request(app).post("/settlements/approve/batch")).send({
        approvals: [
          { settlementRequestId: requestId, accountId: s.b.accountId, categoryId: s.a.incomeCategoryId },
          { settlementRequestId: requestId, ...approvalBody(s) },
          { settlementRequestId: requestId, ...approvalBody(s) },
          { settlementRequestId: "does-not-exist", ...approvalBody(s) }
        ]
      });

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const results = res.body.results as { status: string; statusCode?: number }[];
      expect(results.map((r) => r.status)).toEqual(["failed", "approved", "failed", "failed"]);
      expect(results.map((r) => r.statusCode)).toEqual([400, undefined, 409, 404]);
      expect(await settlementTransactions(s)).toHaveLength(2);
      expect((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).paidAmount.toFixed()).toBe("40");
    });
  });

  describe("privacy", () => {
    function expectNoFields(row: object, fields: string[]) {
      for (const field of fields) expect(row, field).not.toHaveProperty(field);
    }
    function expectNoSecrets(body: unknown, secrets: string[]) {
      const text = JSON.stringify(body);
      for (const secret of secrets) expect(text, secret).not.toContain(secret);
    }

    it("omits the debtor's ledger references from the creditor and the creditor's from the debtor, before and after approval, on REST and /v1", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "20");

      const pendingForCreditor = await as(s.a, request(app).get("/debts"));
      const pendingForDebtor = await as(s.b, request(app).get("/debts"));
      const pendingCreditorRow = pendingForCreditor.body.pendingSettlementRequests[0];
      const pendingDebtorRow = pendingForDebtor.body.pendingSettlementRequests[0];
      expectNoFields(pendingCreditorRow, PRIVATE_DEBTOR_FIELDS);
      expectNoFields(pendingDebtorRow, PRIVATE_CREDITOR_FIELDS);
      expect(pendingDebtorRow.debtorAccountId).toBe(s.b.accountId);
      expectNoFields(pendingForCreditor.body.owedToMe[0].settlementRequests[0], PRIVATE_DEBTOR_FIELDS);
      expectNoSecrets(pendingForCreditor.body, [s.b.accountId, s.b.expenseCategoryId, SECRET_ACCOUNT]);

      const approved = await approve(s, requestId);
      expect(approved.status).toBe(200);
      expectNoFields(approved.body.settlementRequest, PRIVATE_DEBTOR_FIELDS);
      expect(approved.body.settlementRequest.creditorAccountId).toBe(s.a.accountId);
      for (const row of approved.body.debt.settlementRequests) expectNoFields(row, PRIVATE_DEBTOR_FIELDS);
      expectNoSecrets(approved.body, [s.b.accountId, s.b.expenseCategoryId]);

      const expense = await prisma.transaction.findFirstOrThrow({ where: { userId: s.b.user.id, type: "expense", name: { startsWith: "Settlement:" } } });
      const income = await prisma.transaction.findFirstOrThrow({ where: { userId: s.a.user.id, type: "income", name: { startsWith: "Settlement:" } } });
      const afterCreditor = await as(s.a, request(app).get("/debts"));
      const afterDebtor = await as(s.b, request(app).get("/debts"));
      expectNoSecrets(afterCreditor.body, [expense.id, s.b.accountId, s.b.expenseCategoryId]);
      expectNoSecrets(afterDebtor.body, [income.id, s.a.accountId, s.a.incomeCategoryId]);
      const approvedForDebtor = afterDebtor.body.approvedSettlementRequests[0];
      expectNoFields(approvedForDebtor, PRIVATE_CREDITOR_FIELDS);
      expect(approvedForDebtor.debtorTransactionId).toBe(expense.id);

      const v1Creditor = await withKey(s.a.readKey, request(app).get("/v1/debts"));
      const v1Debtor = await withKey(s.b.readKey, request(app).get("/v1/debts"));
      expect(v1Creditor.status).toBe(200);
      expectNoSecrets(v1Creditor.body, [expense.id, s.b.accountId, s.b.expenseCategoryId]);
      expectNoSecrets(v1Debtor.body, [income.id, s.a.accountId, s.a.incomeCategoryId]);
    });

    it("also strips the counterparty from the /v1 approval response", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "20");
      const res = await withKey(s.a.writeKey, request(app).post(`/v1/settlements/${requestId}/approve`)).send(approvalBody(s));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expectNoFields(res.body.settlementRequest, PRIVATE_DEBTOR_FIELDS);
    });
  });

  describe("approval preview", () => {
    const previewUrl = (id: string) => `/settlements/${id}/approval-preview`;
    const query = (s: Scenario) => ({ accountId: s.a.accountId, categoryId: s.a.incomeCategoryId });

    it("shows the creditor's income in full and the debtor's expense by amount only, writing nothing", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "25");
      const txBefore = await prisma.transaction.count();

      const res = await as(s.a, request(app).get(previewUrl(requestId)).query(query(s)));

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const { preview } = res.body;
      expect(preview.blockers).toEqual([]);
      expect(preview.own).toMatchObject({ type: "income", amount: "25", account: { name: "A-Checking" }, category: { name: "Earn" } });
      expect(preview.counterparty).toMatchObject({ role: "debtor", type: "expense", amount: "25", currency: expect.any(String) });
      expect(preview.debt).toMatchObject({ statusAfter: "partial" });
      expect([Number(preview.debt.outstandingBefore), Number(preview.debt.outstandingAfter)]).toEqual([40, 15]);
      const text = JSON.stringify(res.body);
      for (const secret of [SECRET_ACCOUNT, SECRET_CATEGORY, s.b.accountId, s.b.expenseCategoryId]) expect(text).not.toContain(secret);
      expect(await prisma.transaction.count()).toBe(txBefore);
      expect(await prisma.settlementRequest.findUniqueOrThrow({ where: { id: requestId } })).toMatchObject({ status: "pending" });
    });

    it("matches what approval then creates", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "25");
      const preview = (await as(s.a, request(app).get(previewUrl(requestId)).query(query(s)))).body.preview;
      expect((await approve(s, requestId)).status).toBe(200);
      const income = await prisma.transaction.findFirstOrThrow({ where: { userId: s.a.user.id, type: "income", name: preview.own.name } });
      expect(Number(income.amount)).toBe(Number(preview.own.amount));
      expect(income.accountId).toBe(preview.own.account.id);
    });

    it("lists blockers by side without ids, and is 404 for the debtor and strangers, 409 once approved", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "25");

      const missing = await as(s.a, request(app).get(previewUrl(requestId)));
      expect(missing.status).toBe(200);
      expect(missing.body.preview.own).toBeNull();
      expect(missing.body.preview.blockers[0]).toMatchObject({ side: "you" });

      await prisma.account.update({ where: { id: s.b.accountId }, data: { isArchived: true } });
      const requesterBlocked = await as(s.a, request(app).get(previewUrl(requestId)).query(query(s)));
      expect(requesterBlocked.body.preview.blockers[0]).toMatchObject({ side: "requester" });
      expect(JSON.stringify(requesterBlocked.body)).not.toContain(s.b.accountId);
      await prisma.account.update({ where: { id: s.b.accountId }, data: { isArchived: false } });

      expect((await as(s.b, request(app).get(previewUrl(requestId)).query(query(s)))).status).toBe(404);
      expect((await as(s.c, request(app).get(previewUrl(requestId)).query(query(s)))).status).toBe(404);
      expect((await approve(s, requestId)).status).toBe(200);
      expect((await as(s.a, request(app).get(previewUrl(requestId)).query(query(s)))).status).toBe(409);
    });

    it("is available on /v1 with a read key", async () => {
      const s = await scenario();
      const requestId = await requestSettlement(s, "25");
      const res = await withKey(s.a.readKey, request(app).get(`/v1${previewUrl(requestId)}`).query(query(s)));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.preview.own.type).toBe("income");
      expect((await withKey(s.b.readKey, request(app).get(`/v1${previewUrl(requestId)}`).query(query(s)))).status).toBe(404);
    });
  });

  describe("direct settlement", () => {
    it("creates no transactions and tells the debtor no transaction was created and balances did not change", async () => {
      const s = await scenario();
      const before = await prisma.transaction.count();

      const res = await as(s.a, request(app).post(`/debts/${s.participantId}/settle`)).send({});

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(await prisma.transaction.count()).toBe(before);
      const note = await prisma.notification.findFirstOrThrow({ where: { userId: s.b.user.id, type: "settlement_payment_registration_needed" } });
      expect(note.message).toMatch(/No transaction was created automatically/);
      expect(note.message).toMatch(/balances did not change/);
    });
  });
});
