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

// Cross-module integration test: needs Docker (see CLAUDE.local.md). Runs every settlement/shared-expense parity
// operation through /v1 and MCP with creditor A, debtor B and outsider C, and compares the outcome with REST.
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Iface = "v1" | "mcp";
type Op = "requestBatch" | "approve" | "approveBatch" | "reject" | "preview" | "settle" | "updateSharedExpense";

interface Actor {
  jwt: string;
  userId: string;
  accountId: string;
  expenseId: string;
  incomeId: string;
  keyIds: { read: string; write: string };
  keys: { read: string; write: string };
  mcp: { read: Client; write: Client };
}
interface Outcome {
  error: boolean;
  /** HTTP status on /v1; `null` on MCP, where only `isError` is reported. */
  status: number | null;
  data: Json;
  text: string;
}

let app: Express;
let server: Server;
let baseUrl: string;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];
let a: Actor;
let b: Actor;
let c: Actor;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const AUDIT_OPS: Record<Op, [string, string]> = {
  requestBatch: ["settlement.requestBatch", "mcp.request_settlements_batch"],
  approve: ["settlement.approve", "mcp.approve_settlement"],
  approveBatch: ["settlement.approveBatch", "mcp.approve_settlements_batch"],
  reject: ["settlement.reject", "mcp.reject_settlement"],
  preview: ["", ""],
  settle: ["debt.settle", "mcp.settle_debt_directly"],
  updateSharedExpense: ["sharedExpense.update", "mcp.update_shared_expense"]
};

async function connect(key: string) {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: bearer(key) } }));
  return client;
}

async function mintKey(jwt: string, allowWrite: boolean) {
  const res = await request(app).post("/users/me/api-keys").set(bearer(jwt)).send({ name: "k", allowWrite, lifetime: "1m" });
  expect(res.status).toBe(201);
  return { key: res.body.key as string, id: res.body.apiKey.id as string };
}

async function createActor(): Promise<Actor> {
  const { token: jwt, user } = await createAuthedUser(app);
  const post = async (path: string, body: object) => (await request(app).post(path).set(bearer(jwt)).send(body)).body;
  const account = await post("/accounts", { name: "Checking", type: "checking" });
  const expense = await post("/categories", { name: "Debts out", type: "expense" });
  const income = await post("/categories", { name: "Debts in", type: "income" });
  const read = await mintKey(jwt, false);
  const write = await mintKey(jwt, true);
  return {
    jwt,
    userId: user.id,
    accountId: account.account.id,
    expenseId: expense.category.id,
    incomeId: income.category.id,
    keyIds: { read: read.id, write: write.id },
    keys: { read: read.key, write: write.key },
    mcp: { read: await connect(read.key), write: await connect(write.key) }
  };
}

/** Invokes `op` on one interface with the actor's read or write credential; a missing MCP tool counts as an error. */
async function invoke(iface: Iface, actor: Actor, scope: "read" | "write", op: Op, args: Json): Promise<Outcome> {
  vi.mocked(auditLog).mockClear();
  if (iface === "v1") {
    const key = actor.keys[scope];
    const send = async (method: "post" | "put" | "get", path: string, body?: object) => {
      const req = request(app)[method](path).set(bearer(key));
      return method === "get" ? req : req.send(body);
    };
    const { id, ...rest } = args;
    const res = await {
      requestBatch: () => send("post", "/v1/debts/settlement-requests/batch", rest),
      approve: () => send("post", `/v1/settlements/${id}/approve`, rest),
      approveBatch: () => send("post", "/v1/settlements/approve/batch", rest),
      reject: () => send("post", `/v1/settlements/${id}/reject`),
      preview: () => send("get", `/v1/settlements/${id}/approval-preview?${new URLSearchParams(rest)}`),
      settle: () => send("post", `/v1/debts/${id}/settle`, {}),
      updateSharedExpense: () => send("put", `/v1/shared-expenses/${id}`, rest)
    }[op]();
    return { error: res.status >= 400, status: res.status, data: res.body, text: JSON.stringify(res.body) };
  }
  const tool = {
    requestBatch: "request_settlements_batch",
    approve: "approve_settlement",
    approveBatch: "approve_settlements_batch",
    reject: "reject_settlement",
    preview: "preview_settlement_approval",
    settle: "settle_debt_directly",
    updateSharedExpense: "update_shared_expense"
  }[op];
  const toolArgs = op === "settle" ? { debtId: args.id } : args;
  try {
    const res = (await actor.mcp[scope].callTool({ name: tool, arguments: toolArgs })) as Json;
    return { error: res.isError === true, status: null, data: res.structuredContent ?? {}, text: res.content?.[0]?.text ?? "" };
  } catch (error) {
    return { error: true, status: null, data: {}, text: String(error) };
  }
}

/** A shared expense of A with B's accepted share of `share` on a fresh transaction. */
async function newDebt(share = "40") {
  const tx = await prisma.transaction.create({
    data: { userId: a.userId, name: "Dinner", amount: 100, accountAmount: "100", amountInPreferredCurrency: 100, type: "expense", date: new Date("2024-02-01"), accountId: a.accountId }
  });
  const created = await request(app).post("/shared-expenses").set(bearer(a.jwt)).send({
    transactionId: tx.id, title: "Dinner", participants: [{ userId: b.userId, participantName: "B", shareAmount: share }]
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const sharedExpenseId = created.body.sharedExpense.id as string;
  const debt = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpenseId, userId: b.userId } });
  await prisma.sharedExpenseParticipant.update({ where: { id: debt.id }, data: { acceptance: "accepted" } });
  return { debtId: debt.id, sharedExpenseId, share };
}

const requestBody = (debtId: string, amount: string) => ({ debtId, amount, accountId: b.accountId, categoryId: b.expenseId });
const approvalBody = (id: string) => ({ id, accountId: a.accountId, categoryId: a.incomeId });

async function newRequest(share = "40") {
  const debt = await newDebt(share);
  const res = await request(app).post(`/debts/${debt.debtId}/settlement-request`).set(bearer(b.jwt)).send(requestBody(debt.debtId, share));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { ...debt, requestId: res.body.settlementRequest.id as string };
}

/** Outcome of a debt as stored: what must be identical whichever interface produced it. */
async function signature(debtId: string) {
  const debt = await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: debtId } });
  const requests = await prisma.settlementRequest.findMany({ where: { sharedExpenseParticipantId: debtId } });
  return {
    status: debt.status,
    paidAmount: Number(debt.paidAmount),
    requests: requests.map((r) => ({
      status: r.status,
      amount: Number(r.amount),
      debtorTx: r.debtorTransactionId !== null,
      creditorTx: r.creditorTransactionId !== null
    }))
  };
}

const snapshot = () =>
  Promise.all([
    prisma.settlementRequest.findMany({ orderBy: { id: "asc" } }),
    prisma.sharedExpenseParticipant.findMany({ orderBy: { id: "asc" } }),
    prisma.sharedExpense.findMany({ orderBy: { id: "asc" } }),
    prisma.transaction.count()
  ]);

describe("settlement and shared-expense interface parity", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
    server = app.listen(0);
    baseUrl = loopbackOrigin(server);
    a = await createActor();
    b = await createActor();
    c = await createActor();
  }, 180_000);

  afterAll(async () => {
    server?.close();
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  describe.each<Iface>(["v1", "mcp"])("%s", (iface) => {
    const auditName = (op: Op) => AUDIT_OPS[op][iface === "v1" ? 0 : 1];
    const expectAudited = (op: Op, actor: Actor, status: number) =>
      expect(auditLog).toHaveBeenCalledWith(
        expect.objectContaining({ userId: actor.userId, credentialId: actor.keyIds.write, op: auditName(op), ...(iface === "v1" ? { status } : {}) })
      );
    const expectNotFound = (res: Outcome) => {
      expect(res.error).toBe(true);
      if (res.status !== null) expect(res.status).toBe(404);
      else expect(res.text).toMatch(/not found/i);
    };
    const expectReadRefused = (res: Outcome) => {
      expect(res.error).toBe(true);
      if (res.status !== null) expect(res.status).toBe(403);
    };

    it("batch settlement requests: debtor succeeds like REST; creditor, outsider and read key do not", async () => {
      const [d1, d2, r1, r2] = [await newDebt("10"), await newDebt("20"), await newDebt("10"), await newDebt("20")];
      const body = (x: typeof d1, y: typeof d2) => ({ requests: [requestBody(x.debtId, x.share), requestBody(y.debtId, y.share)] });

      const rest = await request(app).post("/debts/settlement-requests/batch").set(bearer(b.jwt)).send(body(r1, r2));
      expect(rest.status).toBe(201);

      const before = await snapshot();
      expectNotFound(await invoke(iface, a, "write", "requestBatch", body(d1, d2)));
      expectNotFound(await invoke(iface, c, "write", "requestBatch", body(d1, d2)));
      expectReadRefused(await invoke(iface, b, "read", "requestBatch", body(d1, d2)));
      const tooMany = await invoke(iface, b, "write", "requestBatch", { requests: Array(51).fill(requestBody(d1.debtId, "10")) });
      expect(tooMany.error).toBe(true);
      if (tooMany.status !== null) expect(tooMany.status).toBe(400);
      expect(await snapshot()).toEqual(before);

      const ok = await invoke(iface, b, "write", "requestBatch", body(d1, d2));
      expect(ok.error, ok.text).toBe(false);
      if (ok.status !== null) expect(ok.status).toBe(201);
      expect(ok.data.settlementRequests).toHaveLength(2);
      expectAudited("requestBatch", b, 201);
      expect(await signature(d1.debtId)).toEqual(await signature(r1.debtId));
      expect(await signature(d2.debtId)).toEqual(await signature(r2.debtId));
      expect((await signature(d1.debtId)).requests).toEqual([{ status: "pending", amount: 10, debtorTx: false, creditorTx: false }]);
      expect(await prisma.notification.count({ where: { userId: a.userId, type: "settlement_requested" } })).toBeGreaterThan(0);
    });

    it("approval preview: creditor reads without writing; debtor, outsider get 404", async () => {
      const { requestId } = await newRequest("15");
      const before = await snapshot();
      const ok = await invoke(iface, a, "read", "preview", approvalBody(requestId));
      expect(ok.error, ok.text).toBe(false);
      expect(ok.data.preview).toBeDefined();
      const rest = await request(app).get(`/settlements/${requestId}/approval-preview`).query({ accountId: a.accountId, categoryId: a.incomeId }).set(bearer(a.jwt));
      expect(ok.data.preview).toEqual(rest.body.preview);
      expectNotFound(await invoke(iface, b, "read", "preview", approvalBody(requestId)));
      expectNotFound(await invoke(iface, c, "read", "preview", approvalBody(requestId)));
      expect(await snapshot()).toEqual(before);
    });

    it("approve: creditor writes both ledgers like REST; debtor, outsider 404; read key refused; no acting-user parameter", async () => {
      const viaRest = await newRequest("25");
      const viaIface = await newRequest("25");
      const rest = await request(app).post(`/settlements/${viaRest.requestId}/approve`).set(bearer(a.jwt)).send({ accountId: a.accountId, categoryId: a.incomeId });
      expect(rest.status).toBe(200);

      const before = await snapshot();
      expectNotFound(await invoke(iface, b, "write", "approve", approvalBody(viaIface.requestId)));
      expectNotFound(await invoke(iface, c, "write", "approve", approvalBody(viaIface.requestId)));
      expectReadRefused(await invoke(iface, a, "read", "approve", approvalBody(viaIface.requestId)));
      expect(await snapshot()).toEqual(before);

      const ok = await invoke(iface, a, "write", "approve", { ...approvalBody(viaIface.requestId), userId: b.userId });
      expect(ok.error, ok.text).toBe(false);
      expectAudited("approve", a, 200);
      expect(await signature(viaIface.debtId)).toEqual(await signature(viaRest.debtId));
      expect(await signature(viaIface.debtId)).toMatchObject({ paidAmount: 25, requests: [{ status: "approved", debtorTx: true, creditorTx: true }] });
      const stored = await prisma.settlementRequest.findUniqueOrThrow({ where: { id: viaIface.requestId } });
      expect((await prisma.transaction.findUniqueOrThrow({ where: { id: stored.creditorTransactionId! } })).userId).toBe(a.userId);
      expect((await prisma.transaction.findUniqueOrThrow({ where: { id: stored.debtorTransactionId! } })).userId).toBe(b.userId);
      expectNotFound({ ...(await invoke(iface, a, "write", "approve", approvalBody(viaIface.requestId))), error: true, status: iface === "v1" ? 404 : null, text: "not found" });
    });

    it("reject: creditor closes the request without transactions like REST; debtor, outsider 404; read key refused", async () => {
      const viaRest = await newRequest("12");
      const viaIface = await newRequest("12");
      expect((await request(app).post(`/settlements/${viaRest.requestId}/reject`).set(bearer(a.jwt))).status).toBe(200);

      const before = await snapshot();
      expectNotFound(await invoke(iface, b, "write", "reject", { id: viaIface.requestId }));
      expectNotFound(await invoke(iface, c, "write", "reject", { id: viaIface.requestId }));
      expectReadRefused(await invoke(iface, a, "read", "reject", { id: viaIface.requestId }));
      expect(await snapshot()).toEqual(before);

      const ok = await invoke(iface, a, "write", "reject", { id: viaIface.requestId });
      expect(ok.error, ok.text).toBe(false);
      expect(ok.data.settlementRequest.status).toBe("rejected");
      expectAudited("reject", a, 200);
      expect(await signature(viaIface.debtId)).toEqual(await signature(viaRest.debtId));
      expect(await prisma.transaction.count()).toBe(before[3]);
    });

    it("batch approve: creditor approves entries like REST; debtor entries fail with 404 and change nothing; cap and scope hold", async () => {
      const [r1, r2, x1, x2] = [await newRequest("5"), await newRequest("6"), await newRequest("5"), await newRequest("6")];
      const body = (x: typeof r1, y: typeof r2) => ({ approvals: [approvalBody(x.requestId), approvalBody(y.requestId)].map(({ id, ...rest }) => ({ settlementRequestId: id, ...rest })) });
      const rest = await request(app).post("/settlements/approve/batch").set(bearer(a.jwt)).send(body(x1, x2));
      expect(rest.status).toBe(200);

      const before = await snapshot();
      for (const actor of [b, c]) {
        const res = await invoke(iface, actor, "write", "approveBatch", body(r1, r2));
        expect(res.status === null || res.status === 200).toBe(true);
        expect(res.data.results.map((r: Json) => [r.status, r.statusCode])).toEqual([["failed", 404], ["failed", 404]]);
      }
      expectReadRefused(await invoke(iface, a, "read", "approveBatch", body(r1, r2)));
      const tooMany = await invoke(iface, a, "write", "approveBatch", { approvals: Array(51).fill(body(r1, r2).approvals[0]) });
      expect(tooMany.error).toBe(true);
      if (tooMany.status !== null) expect(tooMany.status).toBe(400);
      expect(await snapshot()).toEqual(before);

      const ok = await invoke(iface, a, "write", "approveBatch", body(r1, r2));
      expect(ok.error, ok.text).toBe(false);
      expect(ok.data.results.map((r: Json) => r.status)).toEqual(["approved", "approved"]);
      expectAudited("approveBatch", a, 200);
      expect(await signature(r1.debtId)).toEqual(await signature(x1.debtId));
      expect(await signature(r2.debtId)).toEqual(await signature(x2.debtId));
      expect((await signature(r2.debtId)).paidAmount).toBe(6);
    });

    it("direct settle: creditor marks the debt paid like REST; debtor, outsider 404; read key refused", async () => {
      const viaRest = await newDebt("30");
      const viaIface = await newDebt("30");
      expect((await request(app).post(`/debts/${viaRest.debtId}/settle`).set(bearer(a.jwt)).send({})).status).toBe(200);

      const before = await snapshot();
      expectNotFound(await invoke(iface, b, "write", "settle", { id: viaIface.debtId }));
      expectNotFound(await invoke(iface, c, "write", "settle", { id: viaIface.debtId }));
      expectReadRefused(await invoke(iface, a, "read", "settle", { id: viaIface.debtId }));
      expect(await snapshot()).toEqual(before);

      const ok = await invoke(iface, a, "write", "settle", { id: viaIface.debtId });
      expect(ok.error, ok.text).toBe(false);
      expectAudited("settle", a, 200);
      expect(await signature(viaIface.debtId)).toEqual(await signature(viaRest.debtId));
      expect(await signature(viaIface.debtId)).toMatchObject({ status: "paid", paidAmount: 30 });
      expect(await prisma.transaction.count()).toBe(before[3]);
      expect(await prisma.notification.count({ where: { userId: b.userId, type: "settlement_approved" } })).toBeGreaterThan(0);
    });

    it("update shared expense: owner edits like REST with per-participant errors; participant, outsider 404; read key refused", async () => {
      const viaRest = await newDebt("20");
      const viaIface = await newDebt("20");
      const rename = { title: "Renamed" };
      const restUpdate = await request(app).put(`/shared-expenses/${viaRest.sharedExpenseId}`).set(bearer(a.jwt)).send(rename);
      expect(restUpdate.status).toBe(200);

      const before = await snapshot();
      expectNotFound(await invoke(iface, b, "write", "updateSharedExpense", { id: viaIface.sharedExpenseId, ...rename }));
      expectNotFound(await invoke(iface, c, "write", "updateSharedExpense", { id: viaIface.sharedExpenseId, ...rename }));
      expectReadRefused(await invoke(iface, a, "read", "updateSharedExpense", { id: viaIface.sharedExpenseId, ...rename }));
      const tooBig = { id: viaIface.sharedExpenseId, participants: [{ userId: b.userId, participantName: "B", shareAmount: "500" }] };
      const restTooBig = await request(app).put(`/shared-expenses/${viaIface.sharedExpenseId}`).set(bearer(a.jwt)).send({ participants: tooBig.participants });
      expect(restTooBig.status).toBe(400);
      const overshoot = await invoke(iface, a, "write", "updateSharedExpense", tooBig);
      expect(overshoot.error).toBe(true);
      if (overshoot.status !== null) expect(overshoot.status).toBe(400);
      expect(overshoot.text).toContain(JSON.stringify(restTooBig.body.error ?? restTooBig.body.message ?? "").replaceAll('"', ""));
      expect(await snapshot()).toEqual(before);

      const ok = await invoke(iface, a, "write", "updateSharedExpense", { id: viaIface.sharedExpenseId, ...rename });
      expect(ok.error, ok.text).toBe(false);
      expect(ok.data.sharedExpense.title).toBe("Renamed");
      expectAudited("updateSharedExpense", a, 200);
      expect((await prisma.sharedExpense.findUniqueOrThrow({ where: { id: viaIface.sharedExpenseId } })).title).toBe("Renamed");
      expect(await signature(viaIface.debtId)).toEqual(await signature(viaRest.debtId));
    });
  });

  describe("verify-only parity", () => {
    it("lists the new tools only for write keys, with destructive flags per the matrix", async () => {
      const read = (await a.mcp.read.listTools()).tools;
      const write = (await a.mcp.write.listTools()).tools;
      const writeOnly = ["approve_settlement", "approve_settlements_batch", "reject_settlement", "withdraw_settlement", "settle_debt_directly", "request_settlements_batch", "update_shared_expense"];
      expect(read.map((t) => t.name)).toContain("preview_settlement_approval");
      for (const name of writeOnly) {
        expect(read.map((t) => t.name)).not.toContain(name);
        expect(write.map((t) => t.name)).toContain(name);
      }
      for (const name of ["approve_settlement", "approve_settlements_batch", "reject_settlement", "withdraw_settlement", "settle_debt_directly"]) {
        expect(write.find((t) => t.name === name)!.annotations).toMatchObject({ destructiveHint: true });
      }
      for (const name of ["request_settlements_batch", "update_shared_expense"]) {
        expect(write.find((t) => t.name === name)!.annotations?.destructiveHint).toBeFalsy();
      }
      expect(read.find((t) => t.name === "preview_settlement_approval")!.annotations).toMatchObject({ readOnlyHint: true });
    });

    it("exposes group categories on /v1 and MCP and accepts sharedExpense on every create/update interface; get_transaction matches /v1 related fields", async () => {
      const group = await request(app).post("/groups").set(bearer(a.jwt)).send({ name: "Parity" });
      const groupId = group.body.group.id as string;
      await request(app).post(`/groups/${groupId}/members`).set(bearer(a.jwt)).send({ userId: b.userId }).expect(201);
      const cat = await request(app).post(`/groups/${groupId}/categories`).set(bearer(a.jwt)).send({ name: "Shared food", type: "expense" });
      expect(cat.status).toBe(201);
      const viaV1 = (await request(app).get(`/v1/groups/${groupId}`).set(bearer(b.keys.read))).body.group;
      const viaMcp = ((await b.mcp.read.callTool({ name: "list_groups", arguments: { id: groupId } })) as Json).structuredContent!.group;
      expect(viaV1.categories.map((x: Json) => x.id)).toContain(cat.body.category.id);
      expect(viaMcp).toEqual(viaV1);

      const base = { name: "Lunch", amount: "30", type: "expense", date: "2024-03-01", accountId: a.accountId, categoryId: a.expenseId };
      const sharing = (shareAmount: string) => ({ title: "Lunch", participants: [{ userId: b.userId, participantName: "B", shareAmount }] });
      const rest = await request(app).post("/transactions").set(bearer(a.jwt)).send({ ...base, sharedExpense: sharing("10") });
      const v1 = await request(app).post("/v1/transactions").set(bearer(a.keys.write)).send({ ...base, sharedExpense: sharing("10") });
      const mcp = (await a.mcp.write.callTool({ name: "create_transaction", arguments: { ...base, sharedExpense: sharing("10") } })) as Json;
      expect([rest.status, v1.status, mcp.isError]).toEqual([201, 201, undefined]);
      const created = [rest.body.transaction, v1.body.transaction, mcp.structuredContent!.transaction];
      for (const transaction of created) expect(transaction.sharedExpense.participants).toHaveLength(1);

      const plain = await request(app).post("/transactions").set(bearer(a.jwt)).send({ ...base, name: "Plain" });
      const id = plain.body.transaction.id as string;
      const updated = await request(app).put(`/v1/transactions/${id}`).set(bearer(a.keys.write)).send({ sharedExpense: { enabled: true, title: "Lunch", participants: [{ userId: b.userId, share: "5" }] } });
      expect(updated.status, JSON.stringify(updated.body)).toBe(200);
      expect(await prisma.sharedExpenseParticipant.count({ where: { sharedExpense: { transactionId: id }, userId: b.userId } })).toBe(1);
      const unshare = { id, sharedExpense: { enabled: false } };
      const asked = (await a.mcp.write.callTool({ name: "update_transaction", arguments: unshare })) as Json;
      const confirm = /"confirm":\s*"([a-f0-9]{64})"/.exec(asked.content![0]!.text)?.[1];
      const viaMcpUpdate = (await a.mcp.write.callTool({ name: "update_transaction", arguments: { ...unshare, confirm } })) as Json;
      expect(viaMcpUpdate.isError, viaMcpUpdate.content?.[0]?.text).toBeUndefined();

      const settled = await newRequest("7");
      await request(app).post(`/settlements/${settled.requestId}/approve`).set(bearer(a.jwt)).send({ accountId: a.accountId, categoryId: a.incomeId }).expect(200);
      const owner = await prisma.sharedExpense.findUniqueOrThrow({ where: { id: settled.sharedExpenseId } });
      const detailV1 = (await request(app).get(`/v1/transactions/${owner.transactionId}`).set(bearer(a.keys.read))).body.transaction;
      const detailMcp = ((await a.mcp.read.callTool({ name: "get_transaction", arguments: { id: owner.transactionId } })) as Json).structuredContent!.transaction;
      expect(detailV1.relatedSettlements.length).toBeGreaterThan(0);
      expect(detailMcp.relatedSettlements).toEqual(detailV1.relatedSettlements);
      expect(detailMcp.relatedTransactions).toEqual(detailV1.relatedTransactions);
    });
  });
});
