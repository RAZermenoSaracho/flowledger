import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { auditLog } from "../../utils/auditLog.js";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test (needs Docker, see CLAUDE.local.md): deleting a settlement or a shared expense, and direct
// settle, never create, change or delete a Transaction or TransactionRelation of either user, on REST, /v1 and MCP.
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 240_000 });

let app: Express;
let server: Server;
let baseUrl: string;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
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

describe("shared record deletion", () => {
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

  describe("delete settlement", () => {
    it("restores the debt, reopens the expense, notifies the debtor and leaves both users' transactions, relations and balances byte-identical", async () => {
      const { s, requestId } = await paidScenario();
      const before = await moneySnapshot(s);
      expect(JSON.parse(before).relations.length).toBe(2);

      const res = await as(s.a, request(app).delete(`/settlements/${requestId}`));

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.debt).toMatchObject({ id: s.participantId, status: "pending", outstandingAmount: "40" });
      expect(await moneySnapshot(s)).toBe(before);
      expect(await prisma.settlementRequest.count({ where: { id: requestId } })).toBe(0);
      expect(await participantRow(s)).toMatchObject({ status: "pending" });
      expect((await participantRow(s)).paidAmount.toFixed()).toBe("0");
      expect((await expenseRow(s))!.status).toBe("open");
      const notification = await prisma.notification.findFirstOrThrow({
        where: { userId: s.b.user.id, type: "shared_expense_updated", title: "Settlement deleted" }
      });
      expect(notification.metadata).toEqual({ sharedExpenseId: s.sharedExpenseId, participantId: s.participantId });
      expect(notification.message).toContain("40");
      expect(await prisma.notification.count({ where: { userId: s.a.user.id, title: "Settlement deleted" } })).toBe(0);
    });

    it("drops the settlement from the related tab while both transactions remain readable", async () => {
      const { s, requestId } = await paidScenario();
      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: requestId } });
      const before = (await as(s.a, request(app).get(`/transactions/${s.transactionId}`))).body.transaction;
      expect(before.relatedSettlements).toHaveLength(1);

      expect((await as(s.a, request(app).delete(`/settlements/${requestId}`))).status).toBe(200);

      const origin = (await as(s.a, request(app).get(`/transactions/${s.transactionId}`))).body.transaction;
      expect(origin.relatedSettlements).toEqual([]);
      for (const [user, id] of [[s.a, row.creditorTransactionId], [s.b, row.debtorTransactionId]] as const) {
        const own = await as(user, request(app).get(`/transactions/${id}`));
        expect(own.status).toBe(200);
        expect(own.body.transaction.relatedSettlements ?? []).toEqual([]);
        expect(own.body.transaction.relatedTransactions ?? []).toEqual([]);
      }
    });

    it("returns 404 to the debtor and an unrelated user and changes nothing, then 404 on a repeat", async () => {
      const { s, requestId } = await paidScenario();
      const before = await moneySnapshot(s);

      for (const user of [s.b, s.c]) {
        expect((await as(user, request(app).delete(`/settlements/${requestId}`))).status).toBe(404);
      }
      expect(await prisma.settlementRequest.count({ where: { id: requestId } })).toBe(1);
      expect((await participantRow(s)).status).toBe("paid");

      expect((await as(s.a, request(app).delete(`/settlements/${requestId}`))).status).toBe(200);
      expect((await as(s.a, request(app).delete(`/settlements/${requestId}`))).status).toBe(404);
      expect(await moneySnapshot(s)).toBe(before);
    });

    it("refuses a legacy approved row that was never applied with 409 and keeps it as history", async () => {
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

      const res = await as(s.a, request(app).delete(`/settlements/${artifact.id}`));

      expect(res.status).toBe(409);
      expect(String(res.body.message)).toContain("never applied");
      expect(await prisma.settlementRequest.count({ where: { id: artifact.id } })).toBe(1);
      expect(await moneySnapshot(s)).toBe(before);
    });

    it("deletes an applied row whose transactions were both deleted afterwards", async () => {
      const { s, requestId } = await paidScenario();
      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: requestId } });
      expect((await as(s.b, request(app).delete(`/transactions/${row.debtorTransactionId}`))).status).toBe(204);
      expect((await as(s.a, request(app).delete(`/transactions/${row.creditorTransactionId}`))).status).toBe(204);
      const afterTransactionDeletes = await moneySnapshot(s);
      const deleted = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: requestId } });
      expect(deleted).toMatchObject({ debtorTransactionId: null, creditorTransactionId: null, creditorAccountId: s.a.accountId });
      expect(deleted.linkedTransactionDeletedAt).not.toBeNull();

      const res = await as(s.a, request(app).delete(`/settlements/${requestId}`));

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect((await participantRow(s)).status).toBe("pending");
      expect(await moneySnapshot(s)).toBe(afterTransactionDeletes);
    });

    it("refuses with 409 when the amount exceeds what is recorded as paid", async () => {
      const { s, requestId } = await paidScenario();
      await prisma.sharedExpenseParticipant.update({ where: { id: s.participantId }, data: { paidAmount: 10 } });

      const res = await as(s.a, request(app).delete(`/settlements/${requestId}`));

      expect(res.status).toBe(409);
      expect((await participantRow(s)).paidAmount.toFixed()).toBe("10");
      expect(await prisma.settlementRequest.count({ where: { id: requestId } })).toBe(1);
    });
  });

  describe("direct settle", () => {
    it("records an approved row, leaves pending requests pending, writes no transaction, and can be undone", async () => {
      const s = await scenario();
      const pendingId = await requestSettlement(s, "40");
      const before = await moneySnapshot(s);

      const settled = await as(s.a, request(app).post(`/debts/${s.participantId}/settle`)).send({});

      expect(settled.status, JSON.stringify(settled.body)).toBe(200);
      expect(await moneySnapshot(s)).toBe(before);
      expect(await prisma.settlementRequest.findUniqueOrThrow({ where: { id: pendingId } })).toMatchObject({ status: "pending" });
      const direct = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: s.participantId, status: "approved" } });
      expect(direct).toMatchObject({
        debtorUserId: s.b.user.id,
        creditorUserId: s.a.user.id,
        debtorAccountId: null,
        creditorAccountId: null,
        debtorCategoryId: null,
        creditorCategoryId: null,
        debtorTransactionId: null,
        creditorTransactionId: null
      });
      expect(direct.amount.toFixed()).toBe("40");
      expect((await participantRow(s)).status).toBe("paid");
      expect(await prisma.notification.count({ where: { userId: s.b.user.id, type: "settlement_payment_registration_needed" } })).toBe(1);

      const approveAfter = await approve(s, pendingId);
      expect(approveAfter.status).toBe(400);
      expect(String(approveAfter.body.message)).toContain("no remaining balance");
      expect(await prisma.settlementRequest.findUniqueOrThrow({ where: { id: pendingId } })).toMatchObject({ status: "pending" });
      expect(await moneySnapshot(s)).toBe(before);

      expect((await as(s.a, request(app).delete(`/settlements/${direct.id}`))).status).toBe(200);
      expect((await participantRow(s)).status).toBe("pending");
      expect((await expenseRow(s))!.status).toBe("open");
      expect(await moneySnapshot(s)).toBe(before);
    });

    it("rejects a partial pending request that exceeds the remaining balance, naming the balance and never adjusting it", async () => {
      const s = await scenario();
      const first = await requestSettlement(s, "30");
      expect((await approve(s, first)).status).toBe(200);
      const second = await requestSettlement(s, "10");
      await prisma.settlementRequest.update({ where: { id: second }, data: { amount: 25 } });
      const before = await moneySnapshot(s);

      const res = await approve(s, second);

      expect(res.status).toBe(400);
      expect(String(res.body.message)).toContain("remaining balance of 10");
      expect((await prisma.settlementRequest.findUniqueOrThrow({ where: { id: second } })).amount.toFixed()).toBe("25");
      expect(await moneySnapshot(s)).toBe(before);
    });
  });

  describe("delete shared expense", () => {
    it("deletes an expense with accepted and paid shares, keeps every transaction and notifies every participant with counts only", async () => {
      const { s } = await paidScenario();
      const d = await actor();
      const second = await as(s.a, request(app).put(`/transactions/${s.transactionId}`)).send({
        sharedExpense: {
          enabled: true,
          participants: [
            { id: s.participantId, userId: s.b.user.id, share: "40" },
            { userId: d.user.id, share: "20" }
          ]
        }
      });
      expect(second.status, JSON.stringify(second.body)).toBe(200);
      const before = await moneySnapshot(s);

      expect((await as(s.b, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`))).status).toBe(404);
      expect((await as(s.c, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`))).status).toBe(404);
      expect(await expenseRow(s)).not.toBeNull();

      const res = await as(s.a, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`));

      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(await expenseRow(s)).toBeNull();
      expect(await prisma.sharedExpenseParticipant.count({ where: { sharedExpenseId: s.sharedExpenseId } })).toBe(0);
      expect(await prisma.settlementRequest.count({ where: { sharedExpenseParticipantId: s.participantId } })).toBe(0);
      expect(await moneySnapshot(s)).toBe(before);
      for (const user of [s.b, d]) {
        const notification = await prisma.notification.findFirstOrThrow({
          where: { userId: user.user.id, type: "shared_expense_updated", title: "Shared expense deleted" }
        });
        expect(notification.metadata).toEqual({});
        expect(notification.message).toContain("Dinner split");
        expect(notification.message).toContain("2 share(s)");
      }
      expect(await prisma.notification.count({ where: { userId: s.c.user.id, title: "Shared expense deleted" } })).toBe(0);
    });
  });

  describe("concurrency", () => {
    /** Runs `during` the first time `model.findFirst` returns inside the next interactive transaction, then continues that transaction. */
    function interleave(model: "settlementRequest", during: () => Promise<unknown>) {
      const original = prisma.$transaction.bind(prisma) as (...args: unknown[]) => Promise<unknown>;
      let armed = true;
      return vi.spyOn(prisma, "$transaction").mockImplementation(((fn: unknown, options: unknown) => {
        if (typeof fn !== "function" || !armed) return original(fn, options);
        armed = false;
        return original(async (tx: object) => {
          const delegate = new Proxy((tx as Record<string, object>)[model]!, {
            get(target, prop, receiver) {
              const value = Reflect.get(target, prop, receiver);
              if (prop !== "findFirst") return value;
              return async (...args: unknown[]) => {
                const row = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
                await during();
                return row;
              };
            }
          });
          return (fn as (tx: object) => Promise<unknown>)(new Proxy(tx, { get: (t, p, r) => (p === model ? delegate : Reflect.get(t, p, r)) }));
        }, options);
      }) as never);
    }

    it("returns 409 and rolls back an approval that loses to a direct settle committed after it read the debt", async () => {
      const s = await scenario();
      const pendingId = await requestSettlement(s, "40");
      let direct = 0;
      const spy = interleave("settlementRequest", async () => {
        direct = (await as(s.a, request(app).post(`/debts/${s.participantId}/settle`)).send({})).status;
      });

      const approved = await approve(s, pendingId);
      spy.mockRestore();

      expect(direct).toBe(200);
      expect(approved.status, JSON.stringify(approved.body)).toBe(409);
      expect(await prisma.settlementRequest.findUniqueOrThrow({ where: { id: pendingId } })).toMatchObject({ status: "pending" });
      expect((await participantRow(s)).paidAmount.toFixed()).toBe("40");
      expect(await prisma.transaction.count({ where: { name: { startsWith: "Settlement:" }, userId: { in: [s.a.user.id, s.b.user.id] } } })).toBe(0);
    });

    it("returns 409 to a delete that loses to a concurrent delete of the same settlement", async () => {
      const { s, requestId } = await paidScenario();
      let other = 0;
      const spy = interleave("settlementRequest", async () => {
        other = (await as(s.a, request(app).delete(`/settlements/${requestId}`))).status;
      });

      const first = await as(s.a, request(app).delete(`/settlements/${requestId}`));
      spy.mockRestore();

      expect(other).toBe(200);
      expect(first.status, JSON.stringify(first.body)).toBe(409);
      expect((await participantRow(s)).paidAmount.toFixed()).toBe("0");
    });

    it.each([0, 1, 2])("keeps paidAmount equal to the applied settlements when a delete races an approval, round %i", async () => {
      const s = await scenario();
      const firstId = await requestSettlement(s, "10");
      expect((await approve(s, firstId)).status).toBe(200);
      const secondId = await requestSettlement(s, "20");

      const [deleted, approved] = await Promise.all([as(s.a, request(app).delete(`/settlements/${firstId}`)), approve(s, secondId)]);

      expect([deleted.status, approved.status].some((status) => status === 200)).toBe(true);
      for (const status of [deleted.status, approved.status]) expect([200, 409]).toContain(status);
      const applied = await prisma.settlementRequest.findMany({ where: { sharedExpenseParticipantId: s.participantId, status: "approved" } });
      const sum = applied.reduce((total, row) => total + Number(row.amount), 0);
      expect(Number((await participantRow(s)).paidAmount)).toBe(sum);
    });
  });

  describe("/v1 and MCP", () => {
    async function keys(u: Actor, allowWrite = true) {
      const key = (await as(u, request(app).post("/users/me/api-keys")).send({ name: "k", allowWrite, lifetime: "1m" })).body.key as string;
      const client = new Client({ name: "test", version: "1.0.0" });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
      return { key, client };
    }
    const callTool = async (client: Client, name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };

    it("deletes a settlement through /v1 with the audit name and 404s the debtor, a stranger and a read key's write", async () => {
      const { s, requestId } = await paidScenario();
      const before = await moneySnapshot(s);
      const owner = await keys(s.a);
      const readOnly = await keys(s.a, false);
      const debtor = await keys(s.b);
      const stranger = await keys(s.c);

      for (const foreign of [debtor, stranger]) {
        expect((await request(app).delete(`/v1/settlements/${requestId}`).set("Authorization", `Bearer ${foreign.key}`)).status).toBe(404);
      }
      vi.mocked(auditLog).mockClear();
      expect((await request(app).delete(`/v1/settlements/${requestId}`).set("Authorization", `Bearer ${readOnly.key}`)).status).toBe(403);
      expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "settlement.delete", status: 403 }));
      expect(await prisma.settlementRequest.count({ where: { id: requestId } })).toBe(1);

      vi.mocked(auditLog).mockClear();
      const res = await request(app).delete(`/v1/settlements/${requestId}`).set("Authorization", `Bearer ${owner.key}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(auditLog).toHaveBeenCalledTimes(1);
      expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ userId: s.a.user.id, op: "settlement.delete", status: 200 }));
      expect(await moneySnapshot(s)).toBe(before);
    });

    it("deletes a shared expense through /v1 with the audit name, owner only", async () => {
      const { s } = await paidScenario();
      const before = await moneySnapshot(s);
      const owner = await keys(s.a);
      const readOnly = await keys(s.a, false);
      const debtor = await keys(s.b);

      expect((await request(app).delete(`/v1/shared-expenses/${s.sharedExpenseId}`).set("Authorization", `Bearer ${debtor.key}`)).status).toBe(404);
      expect((await request(app).delete(`/v1/shared-expenses/${s.sharedExpenseId}`).set("Authorization", `Bearer ${readOnly.key}`)).status).toBe(403);
      expect(await expenseRow(s)).not.toBeNull();

      vi.mocked(auditLog).mockClear();
      const res = await request(app).delete(`/v1/shared-expenses/${s.sharedExpenseId}`).set("Authorization", `Bearer ${owner.key}`);
      expect(res.status, JSON.stringify(res.body)).toBe(204);
      expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ userId: s.a.user.id, op: "sharedExpense.delete", status: 204 }));
      expect(await expenseRow(s)).toBeNull();
      expect(await moneySnapshot(s)).toBe(before);
    });

    it("exposes the two delete tools as destructive writes only and behaves like REST, 404 included", async () => {
      const { s, requestId } = await paidScenario();
      const before = await moneySnapshot(s);
      const owner = await keys(s.a);
      const readOnly = await keys(s.a, false);
      const debtor = await keys(s.b);

      const tools = (await owner.client.listTools()).tools;
      for (const name of ["delete_settlement", "delete_shared_expense"]) {
        expect(tools.find((tool) => tool.name === name)?.annotations).toMatchObject({ destructiveHint: true });
        expect((await readOnly.client.listTools()).tools.some((tool) => tool.name === name)).toBe(false);
      }

      expect((await callTool(debtor.client, "delete_settlement", { id: requestId })).isError).toBe(true);
      expect((await callTool(debtor.client, "delete_shared_expense", { id: s.sharedExpenseId })).isError).toBe(true);
      expect(await prisma.settlementRequest.count({ where: { id: requestId } })).toBe(1);

      const settlement = await callTool(owner.client, "delete_settlement", { id: requestId });
      expect(settlement.isError, JSON.stringify(settlement)).toBeFalsy();
      expect((await participantRow(s)).status).toBe("pending");
      const expense = await callTool(owner.client, "delete_shared_expense", { id: s.sharedExpenseId });
      expect(expense.isError, JSON.stringify(expense)).toBeFalsy();
      expect(await expenseRow(s)).toBeNull();
      expect(await moneySnapshot(s)).toBe(before);
    });
  });
});
