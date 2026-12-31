import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { confirmed } from "../helpers/confirmed.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test (needs Docker, see CLAUDE.local.md): deleting the original transaction, a settlement
// transaction, a shared expense, an unshare or a participant removal never changes another user's records, on REST,
// /v1 and MCP, with two or more real users over a testcontainers Postgres.
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 240_000 });

let app: Express;
let server: Server;
let baseUrl: string;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Actor = Awaited<ReturnType<typeof createAuthedUser>> & { accountId: string; expenseCategoryId: string; incomeCategoryId: string };
type State = "proposed" | "rejected" | "accepted" | "pending" | "partial" | "paid";
const STATES: State[] = ["proposed", "rejected", "accepted", "pending", "partial", "paid"];
const BLOCKED: State[] = ["accepted", "pending", "partial", "paid"];
const OPEN: State[] = ["proposed", "rejected"];

const as = (u: Pick<Actor, "token">, req: request.Test) => req.set("Authorization", `Bearer ${u.token}`);
const message = (res: request.Response) => String(res.body.message ?? res.body.error ?? "");

async function actor(): Promise<Actor> {
  const user = await createAuthedUser(app);
  const [account, expense, income] = await Promise.all([
    as(user, request(app).post("/accounts")).send({ name: "Cash", type: "cash" }),
    as(user, request(app).post("/categories")).send({ name: "Spend", type: "expense" }),
    as(user, request(app).post("/categories")).send({ name: "Earn", type: "income" })
  ]);
  return {
    ...user,
    accountId: account.body.account.id,
    expenseCategoryId: expense.body.category.id,
    incomeCategoryId: income.body.category.id
  };
}

interface Scenario {
  a: Actor;
  b: Actor;
  c: Actor;
  transactionId: string;
  sharedExpenseId: string;
  participantId: string;
  requestId: string | null;
}

async function requestSettlement(s: Pick<Scenario, "b" | "participantId">, amount: string) {
  const res = await as(s.b, request(app).post(`/debts/${s.participantId}/settlement-request`)).send({
    amount,
    accountId: s.b.accountId,
    categoryId: s.b.expenseCategoryId
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.settlementRequest.id as string;
}

/** The owner's "Only remove my record", confirmed when the server asks. */
const removeRecord = (s: Scenario) =>
  confirmed((confirm) => as(s.a, request(app).delete(`/transactions/${s.transactionId}`).query({ shares: "keep", ...(confirm ? { confirm } : {}) })));

async function approve(s: Pick<Scenario, "a">, requestId: string) {
  return as(s.a, request(app).post(`/settlements/${requestId}/approve`)).send({
    accountId: s.a.accountId,
    categoryId: s.a.incomeCategoryId
  });
}

/** A shares a 100 expense with B (40) in the given consent/settlement state; C is an unrelated user. */
async function scenario(state: State, extra: { name?: string } = {}): Promise<Scenario> {
  const [a, b, c] = [await actor(), await actor(), await actor()];
  const tx = await as(a, request(app).post("/transactions")).send({
    name: extra.name ?? "Dinner",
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
  const s: Scenario = { a, b, c, transactionId, sharedExpenseId: row.sharedExpenseId, participantId: row.id, requestId: null };
  if (state === "rejected") await as(b, request(app).post(`/shared-expenses/${s.sharedExpenseId}/reject`));
  if (state !== "proposed" && state !== "rejected") await as(b, request(app).post(`/shared-expenses/${s.sharedExpenseId}/accept`));
  if (state === "pending") s.requestId = await requestSettlement(s, "40");
  if (state === "partial") {
    s.requestId = await requestSettlement(s, "10");
    expect((await approve(s, s.requestId)).status).toBe(200);
  }
  if (state === "paid") {
    s.requestId = await requestSettlement(s, "40");
    expect((await approve(s, s.requestId)).status).toBe(200);
  }
  return s;
}

/** Everything of B's, and the shares, requests and notifications, as stored; deleting A's records must leave it byte-identical. */
async function othersSnapshot(s: Scenario) {
  const [participants, requests, bTransactions, bNotifications, bAccounts] = await Promise.all([
    prisma.sharedExpenseParticipant.findMany({ where: { sharedExpenseId: s.sharedExpenseId }, orderBy: { id: "asc" } }),
    prisma.settlementRequest.findMany({ where: { sharedExpenseParticipantId: s.participantId }, orderBy: { id: "asc" } }),
    prisma.transaction.findMany({ where: { userId: s.b.user.id }, orderBy: { id: "asc" } }),
    prisma.notification.findMany({ where: { userId: s.b.user.id }, orderBy: { id: "asc" } }),
    prisma.account.findMany({ where: { userId: s.b.user.id }, orderBy: { id: "asc" } })
  ]);
  return JSON.stringify({ participants, requests, bTransactions, bNotifications, bAccounts });
}

const debtsOf = async (u: Pick<Actor, "token">) => {
  const body = (await as(u, request(app).get("/debts"))).body as Json;
  return [...body.iOwe, ...body.owedToMe, ...body.awaitingAcceptance, ...body.settledDebts].map((d: Json) => ({
    id: d.id,
    outstanding: d.outstandingAmount,
    paid: d.paidAmount,
    status: d.status
  }));
};

/** Every settlement request visible in a `/debts`-shaped payload (nested under shares and top-level lists), keyed by id. */
function settlementsIn(body: Json) {
  const found = new Map<string, Json>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") {
      const node = value as Json;
      if (typeof node.id === "string" && "debtorTransactionDeleted" in node) found.set(node.id, node);
      Object.values(node).forEach(walk);
    }
  };
  walk(body);
  return found;
}

const flagsOf = (body: Json, requestId: string) => {
  const row = settlementsIn(body).get(requestId);
  return row && { debtor: row.debtorTransactionDeleted, creditor: row.creditorTransactionDeleted };
};

const sharedExpenseRow = (id: string) => prisma.sharedExpense.findUnique({ where: { id } });

describe("financial record independence", () => {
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

  describe("deleting the original transaction", () => {
    it.each(STATES)("detaches with a snapshot and leaves every other record untouched (%s)", async (state) => {
      const s = await scenario(state);
      const original = await prisma.transaction.findUniqueOrThrow({ where: { id: s.transactionId } });
      const before = await othersSnapshot(s);
      const debtsBefore = await debtsOf(s.b);

      expect((await as(s.b, request(app).delete(`/transactions/${s.transactionId}`))).status).toBe(404);
      expect((await as(s.c, request(app).delete(`/transactions/${s.transactionId}`))).status).toBe(404);
      expect(await prisma.transaction.count({ where: { id: s.transactionId } })).toBe(1);

      const deleteStartedAt = Date.now();
      expect((await removeRecord(s)).status).toBe(204);

      expect(await prisma.transaction.count({ where: { id: s.transactionId } })).toBe(0);
      const detachedRow = await sharedExpenseRow(s.sharedExpenseId);
      expect(detachedRow!.originTransactionDeletedAt!.getTime()).toBeGreaterThanOrEqual(deleteStartedAt - 1000);
      expect(detachedRow!.originTransactionDeletedAt!.getTime()).toBeLessThanOrEqual(Date.now());
      expect(detachedRow).toMatchObject({
        transactionId: null,
        originType: "expense",
        originCurrency: original.executionCurrency,
        originGroupId: null,
        originCategoryId: s.a.expenseCategoryId
      });
      expect(await othersSnapshot(s)).toBe(before);
      expect(await debtsOf(s.b)).toEqual(debtsBefore);
      expect(await prisma.settlementRequest.count({ where: { sharedExpenseParticipantId: s.participantId, linkedTransactionDeletedAt: { not: null } } })).toBe(0);
      for (const viewer of [s.a, s.b]) {
        const detail = await as(viewer, request(app).get(`/shared-expenses/${s.sharedExpenseId}`));
        expect(detail.status).toBe(200);
        expect(detail.body.sharedExpense).toMatchObject({ originTransactionDeleted: true, transactionId: null, transaction: null });
        expect(detail.body.sharedExpense.originTransactionDeletedAt).toBe(detachedRow!.originTransactionDeletedAt!.toISOString());
      }
      const outsiderDetail = await as(s.c, request(app).get(`/shared-expenses/${s.sharedExpenseId}`));
      expect(outsiderDetail.status).toBe(404);
      expect(JSON.stringify(outsiderDetail.body)).not.toContain("originTransactionDeletedAt");
      expect((await removeRecord(s)).status).toBe(404);
      expect(await prisma.transactionCorrection.count({ where: { transactionId: s.transactionId, action: "delete" } })).toBe(1);
    });

    it("keeps a pending request approvable from the snapshot and creates both settlement transactions", async () => {
      const s = await scenario("pending");
      await removeRecord(s);

      const approved = await approve(s, s.requestId!);

      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } });
      expect(row).toMatchObject({ status: "approved", linkedTransactionDeletedAt: null });
      expect(row.debtorTransactionId && row.creditorTransactionId).toBeTruthy();
      expect(await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).toMatchObject({ status: "paid" });
    });

    it("lets a proposed share on a detached expense still be accepted or rejected", async () => {
      const s = await scenario("proposed");
      await removeRecord(s);

      expect((await as(s.b, request(app).post(`/shared-expenses/${s.sharedExpenseId}/accept`))).status).toBe(200);

      const debts = await debtsOf(s.b);
      expect(debts).toEqual([expect.objectContaining({ outstanding: "40", status: "pending" })]);
    });

    it("rejects participant and type edits on a detached expense with an id-free 409 but still allows a title change", async () => {
      const s = await scenario("proposed");
      await removeRecord(s);

      const edit = await as(s.a, request(app).put(`/shared-expenses/${s.sharedExpenseId}`)).send({
        participants: [{ userId: s.b.user.id, participantName: "x", shareAmount: "30" }]
      });
      const rename = await as(s.a, request(app).put(`/shared-expenses/${s.sharedExpenseId}`)).send({ title: "Renamed" });

      expect(edit.status).toBe(409);
      expect(message(edit)).toBe("The original transaction was deleted; this shared expense can no longer be edited.");
      expect(rename.status).toBe(200);
      expect((await sharedExpenseRow(s.sharedExpenseId))?.title).toBe("Renamed");
    });

    it("removes only the deleter's own notifications that reference the transaction", async () => {
      const s = await scenario("accepted");
      const metadata = { transactionId: s.transactionId };
      const countFor = (userId: string) =>
        prisma.notification.count({ where: { userId, metadata: { path: ["transactionId"], equals: s.transactionId } } });
      const bBefore = await countFor(s.b.user.id);
      await prisma.notification.createMany({
        data: [s.a, s.b].map((u) => ({ userId: u.user.id, type: "shared_expense_updated" as const, title: "t", message: "m", metadata }))
      });

      await removeRecord(s);

      expect([await countFor(s.a.user.id), await countFor(s.b.user.id)]).toEqual([0, bBefore + 1]);
    });

    it("shows a participant the Original transaction deleted summary on their settlement transaction", async () => {
      const s = await scenario("paid");
      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } });
      await removeRecord(s);

      const detail = await as(s.b, request(app).get(`/transactions/${row.debtorTransactionId}`));

      expect(detail.status).toBe(200);
      expect(detail.body.transaction.settlementOrigin).toMatchObject({ title: "Dinner split", amount: "100", originTransactionDeleted: true });
    });

    it("does not resurrect or duplicate a Syncfy-imported row when its transaction is deleted", async () => {
      const s = await scenario("proposed");
      const imported = await prisma.providerImportedTransaction.create({
        data: {
          userId: s.a.user.id, provider: "syncfy", providerCredentialId: "cred", providerAccountId: "acc",
          providerTransactionId: `sy-${s.transactionId}`, description: "Dinner", amount: -100, currency: "USD",
          transactionDate: new Date("2024-01-15"), rawData: {}, status: "processed", transactionId: s.transactionId
        }
      });

      await removeRecord(s);

      expect(await prisma.providerImportedTransaction.findUniqueOrThrow({ where: { id: imported.id } })).toMatchObject({
        status: "processed",
        transactionId: null
      });
      await expect(
        prisma.providerImportedTransaction.create({
          data: { userId: s.a.user.id, provider: "syncfy", providerCredentialId: "cred", providerAccountId: "acc", providerTransactionId: imported.providerTransactionId, description: "x", amount: -1, currency: "USD", transactionDate: new Date(), rawData: {} }
        })
      ).rejects.toMatchObject({ code: "P2002" });
      expect(await prisma.providerImportedTransaction.count({ where: { providerTransactionId: imported.providerTransactionId } })).toBe(1);
      expect(await prisma.providerImportedTransaction.count({ where: { userId: s.a.user.id, status: "pending" } })).toBe(0);
    });
  });

  describe("deleting settlement transactions", () => {
    const ORDERS: [string, ("origin" | "debtor" | "creditor")[]][] = [
      ["debtor first", ["debtor", "origin"]],
      ["creditor first", ["creditor", "origin"]],
      ["origin first", ["origin", "debtor", "creditor"]],
      ["debtor then creditor", ["debtor", "creditor"]]
    ];

    it.each(ORDERS)("leaves the settlement approved and the share paid, order-independent (%s)", async (_label, order) => {
      const s = await scenario("paid");
      const request0 = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } });
      const ids = { origin: s.transactionId, debtor: request0.debtorTransactionId!, creditor: request0.creditorTransactionId! };
      const owners = { origin: s.a, debtor: s.b, creditor: s.a };

      expect((await as(s.c, request(app).delete(`/transactions/${ids.debtor}`))).status).toBe(404);
      for (const step of order) {
        const deleted = step === "origin" ? await removeRecord(s) : await as(owners[step], request(app).delete(`/transactions/${ids[step]}`));
        expect(deleted.status).toBe(204);
      }

      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } });
      const settlementDeleted = order.some((step) => step !== "origin");
      expect(row).toMatchObject({
        status: "approved",
        debtorTransactionId: order.includes("debtor") ? null : ids.debtor,
        creditorTransactionId: order.includes("creditor") ? null : ids.creditor
      });
      expect(row.linkedTransactionDeletedAt !== null).toBe(settlementDeleted);
      expect(await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).toMatchObject({ status: "paid" });
      expect(Number((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).paidAmount)).toBe(40);
      expect((await sharedExpenseRow(s.sharedExpenseId))?.transactionId === null).toBe(order.includes("origin"));
    });

    it("keeps a partially paid share partial and the creditor's rows intact when the debtor deletes their payment", async () => {
      const s = await scenario("partial");
      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } });
      const creditorBefore = await prisma.transaction.findUniqueOrThrow({ where: { id: row.creditorTransactionId! } });

      expect((await as(s.b, request(app).delete(`/transactions/${row.debtorTransactionId}`))).status).toBe(204);

      expect(await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).toMatchObject({ status: "partial" });
      expect(await prisma.transaction.findUniqueOrThrow({ where: { id: row.creditorTransactionId! } })).toEqual(creditorBefore);
      expect(await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } })).toMatchObject({
        status: "approved",
        debtorTransactionId: null,
        linkedTransactionDeletedAt: expect.any(Date)
      });
    });
  });

  describe("settlement transaction deleted indicator", () => {
    const debtsBody = async (u: Pick<Actor, "token">) => (await as(u, request(app).get("/debts"))).body as Json;
    const both = async (s: Scenario) => [flagsOf(await debtsBody(s.a), s.requestId!), flagsOf(await debtsBody(s.b), s.requestId!)];
    const persisted = async (s: Scenario) => ({
      share: await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } }),
      row: await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } })
    });

    it("shows no indicator on an untouched approved settlement for either party", async () => {
      const s = await scenario("paid");
      expect(await both(s)).toEqual([{ debtor: false, creditor: false }, { debtor: false, creditor: false }]);
    });

    it("marks the debtor side for both parties when the debtor deletes their payment, leaving every balance unchanged", async () => {
      const s = await scenario("paid");
      const before = await persisted(s);
      const creditorBefore = await prisma.transaction.findUniqueOrThrow({ where: { id: before.row.creditorTransactionId! } });
      const aBalanceBefore = await prisma.account.findUniqueOrThrow({ where: { id: s.a.accountId } });

      expect((await as(s.b, request(app).delete(`/transactions/${before.row.debtorTransactionId}`))).status).toBe(204);

      const after = await persisted(s);
      expect(after.row).toMatchObject({ status: "approved", debtorTransactionId: null, linkedTransactionDeletedAt: expect.any(Date) });
      expect(after.row.creditorTransactionId).toBe(before.row.creditorTransactionId);
      expect(after.share).toMatchObject({ status: "paid" });
      expect(after.share.paidAmount.toFixed()).toBe(before.share.paidAmount.toFixed());
      expect(await prisma.transaction.findUniqueOrThrow({ where: { id: before.row.creditorTransactionId! } })).toEqual(creditorBefore);
      expect(await prisma.account.findUniqueOrThrow({ where: { id: s.a.accountId } })).toEqual(aBalanceBefore);
      expect(await both(s)).toEqual([{ debtor: true, creditor: false }, { debtor: true, creditor: false }]);
    });

    it("marks the creditor side for both parties when the creditor deletes their income transaction", async () => {
      const s = await scenario("paid");
      const before = await persisted(s);
      const debtorBefore = await prisma.transaction.findUniqueOrThrow({ where: { id: before.row.debtorTransactionId! } });

      expect((await as(s.a, request(app).delete(`/transactions/${before.row.creditorTransactionId}`))).status).toBe(204);

      const after = await persisted(s);
      expect(after.row).toMatchObject({ status: "approved", creditorTransactionId: null, linkedTransactionDeletedAt: expect.any(Date) });
      expect(after.share.paidAmount.toFixed()).toBe(before.share.paidAmount.toFixed());
      expect(await prisma.transaction.findUniqueOrThrow({ where: { id: before.row.debtorTransactionId! } })).toEqual(debtorBefore);
      expect(await both(s)).toEqual([{ debtor: false, creditor: true }, { debtor: false, creditor: true }]);
    });

    it("keeps a partially paid share partial and shows the indicator", async () => {
      const s = await scenario("partial");
      const row = (await persisted(s)).row;
      expect((await as(s.b, request(app).delete(`/transactions/${row.debtorTransactionId}`))).status).toBe(204);

      const after = await persisted(s);
      expect(after.share).toMatchObject({ status: "partial" });
      expect(after.share.paidAmount.toFixed()).toBe("10");
      expect(await both(s)).toEqual([{ debtor: true, creditor: false }, { debtor: true, creditor: false }]);
    });

    it("shows both sides, in either deletion order, and after the original is deleted too", async () => {
      for (const order of [["debtor", "creditor"], ["creditor", "debtor"]] as const) {
        const s = await scenario("paid");
        const row = (await persisted(s)).row;
        const ids = { debtor: row.debtorTransactionId!, creditor: row.creditorTransactionId! };
        const owners = { debtor: s.b, creditor: s.a };
        for (const side of order) expect((await as(owners[side], request(app).delete(`/transactions/${ids[side]}`))).status).toBe(204);
        expect((await removeRecord(s)).status).toBe(204);

        expect(await both(s)).toEqual([{ debtor: true, creditor: true }, { debtor: true, creditor: true }]);
        expect((await persisted(s)).share).toMatchObject({ status: "paid" });
      }
    });

    it("leaves a pending request without any indicator when its original is deleted", async () => {
      const s = await scenario("pending");
      expect((await removeRecord(s)).status).toBe(204);
      const row = (await persisted(s)).row;
      expect(row).toMatchObject({ status: "pending", linkedTransactionDeletedAt: null, debtorTransactionId: null });
      expect(await both(s)).toEqual([{ debtor: false, creditor: false }, { debtor: false, creditor: false }]);
    });

    it("shows no indicator for a direct settlement, which has null transaction ids from the start", async () => {
      const s = await scenario("accepted");
      expect((await as(s.a, request(app).post(`/debts/${s.participantId}/settle`))).status).toBe(200);
      const row = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: s.participantId, status: "approved" } });
      expect(row).toMatchObject({ status: "approved", debtorTransactionId: null, creditorTransactionId: null, linkedTransactionDeletedAt: null });
      for (const user of [s.a, s.b]) {
        expect(flagsOf(await debtsBody(user), row.id)).toEqual({ debtor: false, creditor: false });
      }
      expect((await removeRecord(s)).status).toBe(204);
      expect(flagsOf(await debtsBody(s.b), row.id)).toEqual({ debtor: false, creditor: false });
    });

    it("returns 404 to an unrelated user and exposes the flags on the creditor's Related settlements tab", async () => {
      const s = await scenario("paid");
      const row = (await persisted(s)).row;
      expect((await as(s.c, request(app).delete(`/transactions/${row.debtorTransactionId}`))).status).toBe(404);
      expect((await as(s.b, request(app).delete(`/transactions/${row.debtorTransactionId}`))).status).toBe(204);

      const origin = await as(s.a, request(app).get(`/transactions/${s.transactionId}`));
      expect(origin.body.transaction.relatedSettlements).toEqual([
        expect.objectContaining({ id: s.requestId, debtorTransactionDeleted: true, creditorTransactionDeleted: false })
      ]);
      expect(flagsOf(await debtsBody(s.c), s.requestId!)).toBeUndefined();
    });
  });

  describe("direct shared-expense delete, unshare and participant removal", () => {
    const share = (s: Scenario, sharedExpense: object, confirm?: string) =>
      as(s.a, request(app).put(`/transactions/${s.transactionId}`)).send({ sharedExpense, ...(confirm ? { confirm } : {}) });

    const ALWAYS_ALLOWED: [string, (s: Scenario) => Promise<request.Response>, number][] = [
      ["delete the shared expense", (s) => confirmed((confirm) => as(s.a, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`).query(confirm ? { confirm } : {}))), 204],
      ["unshare", (s) => confirmed((confirm) => share(s, { enabled: false }, confirm)), 200]
    ];
    const removeParticipant = (s: Scenario, confirm?: string) =>
      share(s, { enabled: true, participants: [{ manualName: "Cash", share: "10" }] }, confirm);

    for (const [label, run, okStatus] of ALWAYS_ALLOWED) {
      it.each(STATES)(`${label} succeeds, notifies the participant and keeps every transaction when the share is %s`, async (state) => {
        const s = await scenario(state);
        const transactionsBefore = await prisma.transaction.findMany({ where: { userId: { in: [s.a.user.id, s.b.user.id] } }, orderBy: { id: "asc" } });

        const res = await run(s);

        expect(res.status, JSON.stringify(res.body)).toBe(okStatus);
        // Accepted shares are cancelled and keep their settlements; an unanswered or rejected one is removed.
        if (state === "proposed" || state === "rejected") {
          expect(await sharedExpenseRow(s.sharedExpenseId)).toBeNull();
        } else {
          expect(await sharedExpenseRow(s.sharedExpenseId)).toMatchObject({ status: "cancelled" });
          expect(Number((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).shareAmount)).toBe(0);
        }
        expect(await prisma.notification.count({ where: { userId: s.b.user.id, type: "shared_expense_updated" } })).toBeGreaterThan(0);
        expect(await prisma.transaction.findMany({ where: { userId: { in: [s.a.user.id, s.b.user.id] } }, orderBy: { id: "asc" } })).toEqual(transactionsBefore);
      });
    }

    it.each(BLOCKED)("removing the participant asks first, then cancels their share when it is %s", async (state) => {
      const s = await scenario(state);
      const before = await othersSnapshot(s);

      const asked = await removeParticipant(s);

      expect(asked.status, JSON.stringify(asked.body)).toBe(409);
      expect(asked.body.code).toBe("confirmation_required");
      expect(await othersSnapshot(s)).toBe(before);
      expect((await confirmed((confirm) => removeParticipant(s, confirm))).status).toBe(200);
      expect(Number((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).shareAmount)).toBe(0);
    });

    it.each(OPEN)("remove the participant succeeds and notifies the participant when the share is %s", async (state) => {
      const s = await scenario(state);

      const res = await confirmed((confirm) => removeParticipant(s, confirm));

      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(await prisma.sharedExpenseParticipant.count({ where: { id: s.participantId } })).toBe(0);
      expect(await prisma.notification.count({ where: { userId: s.b.user.id, type: "shared_expense_updated" } })).toBeGreaterThan(0);
      expect(await prisma.transaction.count({ where: { id: s.transactionId } })).toBe(1);
    });

    it("returns 404 to the participant and an unrelated user for every direct operation", async () => {
      const s = await scenario("proposed");
      for (const user of [s.b, s.c]) {
        expect((await as(user, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`))).status).toBe(404);
        expect((await as(user, request(app).put(`/transactions/${s.transactionId}`)).send({ sharedExpense: { enabled: false } })).status).toBe(404);
      }
      expect(await sharedExpenseRow(s.sharedExpenseId)).not.toBeNull();
    });

    it("keeps the participant's own reject of an accepted share a 400", async () => {
      const s = await scenario("accepted");

      const res = await as(s.b, request(app).post(`/shared-expenses/${s.sharedExpenseId}/reject`));

      expect(res.status).toBe(400);
      expect(message(res)).toContain("already accepted");
    });

    it.each([0, 1, 2])("never loses to a concurrent accept: delete versus accept, round %i", async () => {
      const s = await scenario("proposed");
      const path = `/shared-expenses/${s.sharedExpenseId}`;
      const { confirm } = (await as(s.a, request(app).delete(path))).body;

      const [del, accept] = await Promise.all([
        as(s.a, request(app).delete(path).query({ confirm })),
        as(s.b, request(app).post(`/shared-expenses/${s.sharedExpenseId}/accept`))
      ]);

      const row = await sharedExpenseRow(s.sharedExpenseId);
      if (del.status === 204) {
        expect(row).toBeNull();
        expect([200, 400, 404]).toContain(accept.status);
      } else {
        expect(del.status).toBe(409);
        expect(accept.status).toBe(200);
        expect(row).not.toBeNull();
        expect((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).acceptance).toBe("accepted");
      }
    });

    it("loses deterministically to an accept that commits between the guard read and the delete", async () => {
      const s = await scenario("proposed");
      const { confirm } = (await as(s.a, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`))).body;
      const original = prisma.$transaction.bind(prisma) as (...args: unknown[]) => Promise<unknown>;
      let armed = true;
      let acceptStatus = 0;
      const spy = vi.spyOn(prisma, "$transaction").mockImplementation(((fn: unknown, options: unknown) => {
        if (typeof fn !== "function" || !armed) return original(fn, options);
        armed = false;
        return original(async (tx: object) => {
          const sharedExpense = new Proxy((tx as { sharedExpense: object }).sharedExpense, {
            get(target, prop, receiver) {
              const value = Reflect.get(target, prop, receiver);
              if (prop !== "findFirst") return value;
              return async (...args: unknown[]) => {
                const row = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
                acceptStatus = (await as(s.b, request(app).post(`/shared-expenses/${s.sharedExpenseId}/accept`))).status;
                return row;
              };
            }
          });
          return (fn as (tx: object) => Promise<unknown>)(new Proxy(tx, { get: (t, p, r) => (p === "sharedExpense" ? sharedExpense : Reflect.get(t, p, r)) }));
        }, options);
      }) as never);

      const del = await as(s.a, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`).query({ confirm }));
      spy.mockRestore();

      expect(acceptStatus).toBe(200);
      expect([204, 409]).toContain(del.status);
      if (del.status === 409) {
        expect(await sharedExpenseRow(s.sharedExpenseId)).not.toBeNull();
        expect((await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).acceptance).toBe("accepted");
      } else {
        expect(await sharedExpenseRow(s.sharedExpenseId)).toBeNull();
      }
    });

    it.each([0, 1, 2])("never loses to a concurrent accept: unshare versus accept, round %i", async () => {
      const s = await scenario("proposed");

      const { confirm } = (await share(s, { enabled: false })).body;
      const [unshare, accept] = await Promise.all([
        share(s, { enabled: false }, confirm),
        as(s.b, request(app).post(`/shared-expenses/${s.sharedExpenseId}/accept`))
      ]);

      const row = await sharedExpenseRow(s.sharedExpenseId);
      if (unshare.status === 200) {
        expect(row).toBeNull();
        expect([200, 400, 404]).toContain(accept.status);
      } else {
        expect(unshare.status).toBe(409);
        expect(accept.status).toBe(200);
        expect(row).not.toBeNull();
      }
    });

    it.each([0, 1, 2])("keeps the settlement approvable when the original delete races an approve, round %i", async () => {
      const s = await scenario("pending");

      const path = `/transactions/${s.transactionId}`;
      const { confirm } = (await as(s.a, request(app).delete(path).query({ shares: "keep" }))).body;
      const [del, approved] = await Promise.all([
        as(s.a, request(app).delete(path).query({ shares: "keep", confirm })),
        approve(s, s.requestId!)
      ]);

      // An approval that commits first changes what was confirmed, so the delete asks again.
      expect(del.status === 409 ? (await removeRecord(s)).status : del.status).toBe(204);
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      expect(await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } })).toMatchObject({ status: "approved" });
      expect(await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId } })).toMatchObject({ status: "paid" });
      expect((await sharedExpenseRow(s.sharedExpenseId))?.transactionId).toBeNull();
    });
  });

  describe("a winner whose commit is slow to become visible", () => {
    // `commit_delay` holds every commit for 100 ms after its conflict checks, so attempts made meanwhile still lose.
    const commitDelay = async (statements: string[]) => {
      for (const statement of [...statements, "SELECT pg_reload_conf()"]) await prisma.$executeRawUnsafe(statement);
      await new Promise((resolve) => setTimeout(resolve, 200));
    };
    afterAll(() => commitDelay(["ALTER SYSTEM RESET commit_delay", "ALTER SYSTEM RESET commit_siblings"]));

    it("still approves while the original is being deleted", async () => {
      const s = await scenario("pending");
      const path = `/transactions/${s.transactionId}`;
      // Confirmed beforehand, so the delete writes and really competes with the approval.
      const { confirm } = (await as(s.a, request(app).delete(path).query({ shares: "keep" }))).body;
      await commitDelay(["ALTER SYSTEM SET commit_delay = 100000", "ALTER SYSTEM SET commit_siblings = 0"]);

      const [del, approved] = await Promise.all([
        as(s.a, request(app).delete(path).query({ shares: "keep", confirm })),
        approve(s, s.requestId!)
      ]);

      // An approval that commits first changes what was confirmed, so the delete asks again.
      if (del.status === 409) expect(del.body.code).toBe("confirmation_required");
      expect(del.status === 409 ? (await removeRecord(s)).status : del.status, JSON.stringify(del.body)).toBe(204);
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    });
  });

  describe("atomic rollback on a forced failure", () => {
    beforeAll(async () => {
      await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION fail_on_boom() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'boom'; END; $$ LANGUAGE plpgsql`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER boom_transaction BEFORE DELETE ON "Transaction" FOR EACH ROW WHEN (OLD.name = 'boom') EXECUTE FUNCTION fail_on_boom()`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER boom_shared_expense BEFORE DELETE ON "SharedExpense" FOR EACH ROW WHEN (OLD.title = 'boom') EXECUTE FUNCTION fail_on_boom()`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER boom_participant BEFORE DELETE ON "SharedExpenseParticipant" FOR EACH ROW WHEN (OLD."participantName" = 'boom') EXECUTE FUNCTION fail_on_boom()`);
    });

    afterAll(async () => {
      for (const [name, table] of [["boom_transaction", "Transaction"], ["boom_shared_expense", "SharedExpense"], ["boom_participant", "SharedExpenseParticipant"]]) {
        await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON "${table}"`);
      }
      await prisma.$executeRawUnsafe("DROP FUNCTION IF EXISTS fail_on_boom()");
    });

    it("transaction delete: snapshot, marker, notification cleanup and correction all roll back", async () => {
      const s = await scenario("paid", { name: "boom" });
      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } });
      await prisma.notification.create({ data: { userId: s.a.user.id, type: "shared_expense_updated", title: "t", message: "m", metadata: { transactionId: s.transactionId } } });
      const before = await othersSnapshot(s);
      const expenseBefore = await sharedExpenseRow(s.sharedExpenseId);
      const aNotifications = () => prisma.notification.count({ where: { userId: s.a.user.id, metadata: { path: ["transactionId"], equals: s.transactionId } } });
      const aBefore = await aNotifications();

      expect((await removeRecord(s)).status).toBe(500);

      expect(await sharedExpenseRow(s.sharedExpenseId)).toEqual(expenseBefore);
      expect(await othersSnapshot(s)).toBe(before);
      expect(await prisma.transactionCorrection.count({ where: { transactionId: s.transactionId, action: "delete" } })).toBe(0);
      expect(await aNotifications()).toBe(aBefore);
      expect((await prisma.settlementRequest.findUniqueOrThrow({ where: { id: row.id } })).linkedTransactionDeletedAt).toBeNull();
      expect(await prisma.transaction.count({ where: { id: s.transactionId } })).toBe(1);
    });

    it("transaction delete of a settlement transaction rolls the marker back with the failed delete", async () => {
      const s = await scenario("paid");
      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } });
      await prisma.transaction.update({ where: { id: row.debtorTransactionId! }, data: { name: "boom" } });

      expect((await as(s.b, request(app).delete(`/transactions/${row.debtorTransactionId}`))).status).toBe(500);

      expect(await prisma.settlementRequest.findUniqueOrThrow({ where: { id: row.id } })).toEqual(row);
    });

    it("shared expense delete: the owner's notifications and the participants come back after the failure", async () => {
      const s = await scenario("proposed");
      await prisma.sharedExpense.update({ where: { id: s.sharedExpenseId }, data: { title: "boom" } });
      await prisma.notification.create({ data: { userId: s.a.user.id, type: "shared_expense_updated", title: "t", message: "m", metadata: { sharedExpenseId: s.sharedExpenseId } } });

      expect((await confirmed((confirm) => as(s.a, request(app).delete(`/shared-expenses/${s.sharedExpenseId}`).query(confirm ? { confirm } : {})))).status).toBe(500);

      expect(await sharedExpenseRow(s.sharedExpenseId)).not.toBeNull();
      expect(await prisma.sharedExpenseParticipant.count({ where: { sharedExpenseId: s.sharedExpenseId } })).toBe(1);
      expect(await prisma.notification.count({ where: { userId: s.a.user.id, metadata: { path: ["sharedExpenseId"], equals: s.sharedExpenseId } } })).toBe(1);
      expect(await prisma.notification.count({ where: { userId: s.b.user.id, type: "shared_expense_updated" } })).toBe(0);
    });

    it("owner remove-participant: the share edit made before the failing delete rolls back", async () => {
      const s = await scenario("proposed");
      await as(s.a, request(app).put(`/transactions/${s.transactionId}`)).send({
        sharedExpense: { enabled: true, participants: [{ id: s.participantId, userId: s.b.user.id, share: "40" }, { manualName: "boom", share: "10" }] }
      });
      const before = await othersSnapshot(s);

      const res = await as(s.a, request(app).put(`/transactions/${s.transactionId}`)).send({
        sharedExpense: { enabled: true, participants: [{ id: s.participantId, userId: s.b.user.id, share: "30" }] }
      });

      expect(res.status).toBe(500);
      expect(await othersSnapshot(s)).toBe(before);
      expect(await prisma.sharedExpenseParticipant.count({ where: { sharedExpenseId: s.sharedExpenseId } })).toBe(2);
    });
  });

  describe("group visibility of the origin snapshot", () => {
    it("hides the group and its category from a participant outside it and keeps them for members", async () => {
      const [a, member, outsider] = [await actor(), await actor(), await actor()];
      const group = await as(a, request(app).post("/groups")).send({ name: "Secret Trip" });
      const groupId = group.body.group.id as string;
      await prisma.groupMember.create({ data: { groupId, userId: member.user.id, role: "member" } });
      const groupCategory = await prisma.category.create({
        data: { name: "Hotels", type: "expense", groupId, users: { create: [{ userId: a.user.id }, { userId: member.user.id }] } }
      });
      const tx = await prisma.transaction.create({
        data: { userId: a.user.id, groupId, categoryId: groupCategory.id, name: "Hotel", amount: 100, type: "expense", date: new Date("2024-01-15"), executionCurrency: "USD", amountInPreferredCurrency: 100 }
      });
      const shared = await as(a, request(app).put(`/transactions/${tx.id}`)).send({
        sharedExpense: { enabled: true, participants: [{ userId: member.user.id, share: "30" }, { userId: outsider.user.id, share: "30" }] }
      });
      expect(shared.status, JSON.stringify(shared.body)).toBe(200);
      const expense = await prisma.sharedExpense.findFirstOrThrow({ where: { transactionId: tx.id } });
      for (const user of [member, outsider]) await as(user, request(app).post(`/shared-expenses/${expense.id}/accept`));

      const removed = await confirmed((confirm) =>
        as(a, request(app).delete(`/transactions/${tx.id}`).query({ shares: "keep", ...(confirm ? { confirm } : {}) }))
      );
      expect(removed.status).toBe(204);

      const outsiderViews = [
        await as(outsider, request(app).get(`/shared-expenses/${expense.id}`)),
        await as(outsider, request(app).get("/shared-expenses")),
        await as(outsider, request(app).get("/debts"))
      ];
      for (const view of outsiderViews) {
        const json = JSON.stringify(view.body);
        expect(view.status).toBe(200);
        expect(json).not.toContain(groupId);
        expect(json).not.toContain(groupCategory.id);
        expect(json).not.toContain("Secret Trip");
      }
      expect(outsiderViews[0]!.body.sharedExpense).toMatchObject({ originGroupId: null, originCategoryId: null, originTransactionDeleted: true });
      expect((await as(member, request(app).get(`/shared-expenses/${expense.id}`))).body.sharedExpense).toMatchObject({
        originGroupId: groupId,
        originCategoryId: groupCategory.id
      });
      expect((await as(a, request(app).get(`/shared-expenses/${expense.id}`))).body.sharedExpense.originGroupId).toBe(groupId);
    });
  });

  describe("/v1 and MCP behave like the web API", () => {
    async function keys(u: Actor) {
      const mint = async (allowWrite: boolean) =>
        (await as(u, request(app).post("/users/me/api-keys")).send({ name: "k", allowWrite, lifetime: "1m" })).body.key as string;
      const key = await mint(true);
      const client = new Client({ name: "test", version: "1.0.0" });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }));
      return { key, client };
    }
    const callTool = async (client: Client, name: string, args: Record<string, unknown>) => {
      try {
        return (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
      } catch (error) {
        return { isError: true, content: [{ text: String(error) }] };
      }
    };

    /** {@link confirmed} for an MCP tool, whose refusal carries the hash in its error text. */
    async function confirmedTool(client: Parameters<typeof callTool>[0], name: string, args: Record<string, unknown>) {
      const first = await callTool(client, name, args);
      const confirm = first.isError ? /"confirm":\s*"([a-f0-9]{64})"/.exec(first.content[0]!.text)?.[1] : undefined;
      return confirm ? callTool(client, name, { ...args, confirm }) : first;
    }

    it("deletes the original with the same detach on REST, /v1 and MCP and 404s a foreign id on each", async () => {
      const shape = async (s: Scenario) =>
        JSON.stringify({
          expense: { ...(await sharedExpenseRow(s.sharedExpenseId)), id: 0, ownerUserId: 0, transactionId: null, createdAt: 0, updatedAt: 0, originCategoryId: 0, originTransactionDeletedAt: 0 },
          participant: await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: s.participantId }, select: { acceptance: true, status: true, paidAmount: true } })
        });
      const results: string[] = [];
      for (const surface of ["rest", "v1", "mcp"] as const) {
        const s = await scenario("accepted");
        const { key, client } = await keys(s.a);
        const foreign = await keys(s.c);
        const foreignRes =
          surface === "rest"
            ? (await as(s.c, request(app).delete(`/transactions/${s.transactionId}`))).status
            : surface === "v1"
              ? (await request(app).delete(`/v1/transactions/${s.transactionId}`).set("Authorization", `Bearer ${foreign.key}`)).status
              : ((await callTool(foreign.client, "delete_transaction", { id: s.transactionId })).isError ? 404 : 200);
        expect(foreignRes).toBe(404);
        const ownRes =
          surface === "rest"
            ? (await removeRecord(s)).status
            : surface === "v1"
              ? (await confirmed((confirm) => request(app).delete(`/v1/transactions/${s.transactionId}`).query({ shares: "keep", ...(confirm ? { confirm } : {}) }).set("Authorization", `Bearer ${key}`))).status
              : ((await confirmedTool(client, "delete_transaction", { id: s.transactionId, shares: "keep" })).isError ? 500 : 204);
        expect(ownRes).toBe(204);
        results.push(await shape(s));
        expect(await sharedExpenseRow(s.sharedExpenseId)).toMatchObject({ transactionId: null, originType: "expense", originTransactionDeletedAt: expect.any(Date) });
      }
      expect(new Set(results).size).toBe(1);
    });

    it("exposes the same settlement deletion flags on REST, /v1 and MCP", async () => {
      const s = await scenario("paid");
      const row = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: s.requestId! } });
      expect((await as(s.b, request(app).delete(`/transactions/${row.debtorTransactionId}`))).status).toBe(204);
      const { key, client } = await keys(s.a);

      const rest = (await as(s.a, request(app).get("/debts"))).body as Json;
      const v1 = (await request(app).get("/v1/debts").set("Authorization", `Bearer ${key}`)).body as Json;
      const mcp = JSON.parse((await callTool(client, "list_debts", {})).content[0]!.text) as Json;

      for (const body of [rest, v1, mcp]) {
        expect(flagsOf(body, s.requestId!)).toEqual({ debtor: true, creditor: false });
      }

      const wanted = [expect.objectContaining({ id: s.requestId, debtorTransactionDeleted: true, creditorTransactionDeleted: false })];
      const restTx = (await as(s.a, request(app).get(`/transactions/${s.transactionId}`))).body.transaction;
      const v1Tx = (await request(app).get(`/v1/transactions/${s.transactionId}`).set("Authorization", `Bearer ${key}`)).body;
      const mcpTx = JSON.parse((await callTool(client, "get_transaction", { id: s.transactionId })).content[0]!.text) as Json;
      for (const tx of [restTx, v1Tx.transaction ?? v1Tx, mcpTx.transaction ?? mcpTx]) {
        expect(tx.relatedSettlements).toEqual(wanted);
      }
    });

    it("unshares an accepted share on REST, /v1 and MCP alike, keeping the transaction", async () => {
      const results: unknown[] = [];
      for (const surface of ["rest", "v1", "mcp"] as const) {
        const s = await scenario("accepted");
        const { key, client } = await keys(s.a);
        const body = { sharedExpense: { enabled: false } };
        const status =
          surface === "rest"
            ? (await confirmed((confirm) => as(s.a, request(app).put(`/transactions/${s.transactionId}`)).send({ ...body, confirm }))).status
            : surface === "v1"
              ? (await confirmed((confirm) => request(app).put(`/v1/transactions/${s.transactionId}`).set("Authorization", `Bearer ${key}`).send({ ...body, confirm }))).status
              : ((await confirmedTool(client, "update_transaction", { id: s.transactionId, ...body })).isError ? 500 : 200);
        results.push(status);
        expect(await sharedExpenseRow(s.sharedExpenseId)).toMatchObject({ status: "cancelled" });
        expect(await prisma.transaction.count({ where: { id: s.transactionId } })).toBe(1);
      }
      expect(results).toEqual([200, 200, 200]);
    });
  });
});
