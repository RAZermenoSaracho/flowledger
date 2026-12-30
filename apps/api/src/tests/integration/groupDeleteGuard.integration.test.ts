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

// Cross-module integration test: needs Docker (see CLAUDE.local.md). Two real users (A admin, B member) and a
// stranger C prove that deleting a group or group category used by another member's records is refused on REST,
// /v1 and MCP with one message, and that nothing persisted changes.

const GROUP_MESSAGE = "Other users have records in this group. Archive it instead.";
const CATEGORY_MESSAGE = "Other users have records using this category. Archive it instead.";

let app: Express;
let server: Server;
let baseUrl: string;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

interface Actor {
  jwt: string;
  userId: string;
  accountId: string;
  writeKey: string;
  mcp: Client;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function createActor(): Promise<Actor> {
  const { token: jwt, user } = await createAuthedUser(app);
  const account = await request(app).post("/accounts").set(bearer(jwt)).send({ name: "Checking", type: "checking" });
  const key = await request(app).post("/users/me/api-keys").set(bearer(jwt)).send({ name: "k", allowWrite: true, lifetime: "1m" });
  const mcp = new Client({ name: "test", version: "1.0.0" });
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: bearer(key.body.key) } })
  );
  return { jwt, userId: user.id, accountId: account.body.account.id, writeKey: key.body.key, mcp };
}

async function mcpDeleteCategory(actor: Actor, id: string) {
  return (await actor.mcp.callTool({ name: "delete_category", arguments: { id } })) as {
    isError?: boolean;
    content: { text: string }[];
  };
}

async function newGroup() {
  const group = await request(app).post("/groups").set(bearer(a.jwt)).send({ name: "Trip" });
  const groupId = group.body.group.id as string;
  const member = await request(app).post(`/groups/${groupId}/members`).set(bearer(a.jwt)).send({ userId: b.userId });
  expect(member.status).toBe(201);
  const category = await request(app).post(`/groups/${groupId}/categories`).set(bearer(a.jwt)).send({ name: "Food", type: "expense" });
  expect(category.status).toBe(201);
  return { groupId, categoryId: category.body.category.id as string };
}

async function createTransaction(actor: Actor, groupId: string, categoryId: string) {
  return request(app).post("/transactions").set(bearer(actor.jwt)).send({
    name: "Dinner", amount: "10", type: "expense", date: "2024-02-01", accountId: actor.accountId, categoryId, groupId
  });
}

const snapshot = (groupId: string, categoryId: string) =>
  Promise.all([
    prisma.group.findMany({ where: { id: groupId } }),
    prisma.category.findMany({ where: { groupId }, orderBy: { id: "asc" } }),
    prisma.categoryUser.findMany({ where: { categoryId }, orderBy: { id: "asc" } }),
    prisma.groupMember.findMany({ where: { groupId }, orderBy: { id: "asc" } }),
    prisma.transaction.findMany({ orderBy: { id: "asc" } })
  ]);

let a: Actor;
let b: Actor;
let c: Actor;

describe("group and group category delete guards", () => {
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

  it("refuses to delete a group or category used by another member and leaves every row unchanged", async () => {
    const { groupId, categoryId } = await newGroup();
    const tx = await createTransaction(b, groupId, categoryId);
    expect(tx.status, JSON.stringify(tx.body)).toBe(201);
    const before = await snapshot(groupId, categoryId);

    const group = await request(app).delete(`/groups/${groupId}`).set(bearer(a.jwt));
    const category = await request(app).delete(`/categories/${categoryId}`).set(bearer(a.jwt));
    const v1 = await request(app).delete(`/v1/categories/${categoryId}`).set(bearer(a.writeKey));
    const mcp = await mcpDeleteCategory(a, categoryId);

    expect(group.body.message).toBe(GROUP_MESSAGE);
    for (const res of [category, v1]) {
      expect(res.body.message).toBe(CATEGORY_MESSAGE);
    }
    for (const res of [group, category, v1]) {
      expect(res.status).toBe(409);
      expect(JSON.stringify(res.body)).not.toContain(groupId);
      expect(JSON.stringify(res.body)).not.toContain(categoryId);
    }
    expect(mcp.isError).toBe(true);
    expect(mcp.content[0]?.text).toContain(CATEGORY_MESSAGE);
    expect(await snapshot(groupId, categoryId)).toEqual(before);
    const stored = await prisma.transaction.findUniqueOrThrow({ where: { id: tx.body.transaction.id } });
    expect(stored).toMatchObject({ userId: b.userId, groupId, categoryId });
  });

  it("refuses when only another member's imported transaction references the category", async () => {
    const { groupId, categoryId } = await newGroup();
    await prisma.providerImportedTransaction.create({
      data: {
        userId: b.userId, categoryId, provider: "syncfy", providerCredentialId: "c", providerAccountId: "p",
        providerTransactionId: `imp-${categoryId}`, description: "x", amount: 1, currency: "USD",
        transactionDate: new Date(), rawData: {}
      }
    });

    const res = await request(app).delete(`/categories/${categoryId}`).set(bearer(a.jwt));

    expect(res.status).toBe(409);
    expect(await prisma.category.count({ where: { id: categoryId } })).toBe(1);
    expect(await prisma.providerImportedTransaction.count({ where: { categoryId } })).toBe(1);
    expect((await request(app).delete(`/groups/${groupId}`).set(bearer(a.jwt))).status).toBe(409);
  });

  it("refuses when only another user's settlement request uses the category", async () => {
    const { categoryId } = await newGroup();
    const base = await prisma.transaction.create({
      data: { userId: a.userId, name: "Base", amount: 10, amountInPreferredCurrency: 10, type: "expense", date: new Date() }
    });
    const expense = await prisma.sharedExpense.create({
      data: { transactionId: base.id, ownerUserId: a.userId, title: "Base", totalAmount: 10 }
    });
    const participant = await prisma.sharedExpenseParticipant.create({
      data: { sharedExpenseId: expense.id, userId: b.userId, participantName: "B", shareAmount: 5 }
    });
    await prisma.settlementRequest.create({
      data: {
        sharedExpenseParticipantId: participant.id, debtorUserId: b.userId, creditorUserId: a.userId,
        amount: 5, debtorCategoryId: categoryId
      }
    });

    const res = await request(app).delete(`/categories/${categoryId}`).set(bearer(a.jwt));

    expect(res.status).toBe(409);
    expect(res.body.message).toBe(CATEGORY_MESSAGE);
    expect(await prisma.category.count({ where: { id: categoryId } })).toBe(1);
    expect(await prisma.settlementRequest.count({ where: { debtorCategoryId: categoryId } })).toBe(1);
  });

  it("refuses when another user's transaction references the category only as its expense offset category", async () => {
    const { categoryId } = await newGroup();
    const offset = await prisma.transaction.create({
      data: {
        userId: b.userId, name: "Offset", amount: 5, amountInPreferredCurrency: 5, type: "income",
        date: new Date(), expenseOffsetCategoryId: categoryId
      }
    });

    const res = await request(app).delete(`/categories/${categoryId}`).set(bearer(a.jwt));

    expect(res.status).toBe(409);
    expect(res.body.message).toBe(CATEGORY_MESSAGE);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: offset.id } })).toMatchObject({
      expenseOffsetCategoryId: categoryId
    });
  });

  it("refuses while another user's detached shared expense still points at the group and category", async () => {
    const { groupId, categoryId } = await newGroup();
    const tx = await createTransaction(b, groupId, categoryId);
    const shared = await request(app).put(`/transactions/${tx.body.transaction.id}`).set(bearer(b.jwt)).send({
      sharedExpense: { enabled: true, title: "Split", participants: [{ userId: a.userId, share: "4" }] }
    });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    const share = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: a.userId, sharedExpense: { transactionId: tx.body.transaction.id } } });
    expect((await request(app).post(`/shared-expenses/${share.sharedExpenseId}/accept`).set(bearer(a.jwt))).status).toBe(200);
    expect((await confirmed((confirm) => request(app).delete(`/transactions/${tx.body.transaction.id}`).query({ shares: "keep", ...(confirm ? { confirm } : {}) }).set(bearer(b.jwt)))).status).toBe(204);
    const detached = await prisma.sharedExpense.findUniqueOrThrow({ where: { id: share.sharedExpenseId } });
    expect(detached).toMatchObject({ transactionId: null, ownerUserId: b.userId, originGroupId: groupId, originCategoryId: categoryId });

    const group = await request(app).delete(`/groups/${groupId}`).set(bearer(a.jwt));
    const category = await request(app).delete(`/categories/${categoryId}`).set(bearer(a.jwt));

    expect(group.status).toBe(409);
    expect(group.body.message).toBe(GROUP_MESSAGE);
    expect(category.status).toBe(409);
    expect(category.body.message).toBe(CATEGORY_MESSAGE);
    expect(await prisma.group.count({ where: { id: groupId } })).toBe(1);
    expect(await prisma.category.count({ where: { id: categoryId } })).toBe(1);
    expect(await prisma.sharedExpense.findUniqueOrThrow({ where: { id: share.sharedExpenseId } })).toEqual(detached);
    expect(await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: share.id } })).toMatchObject({ userId: a.userId, acceptance: "accepted" });
  });

  it("refuses when the deleter's own detached shared expense still has another user's share", async () => {
    const { groupId, categoryId } = await newGroup();
    const tx = await createTransaction(a, groupId, categoryId);
    const shared = await request(app).put(`/transactions/${tx.body.transaction.id}`).set(bearer(a.jwt)).send({
      sharedExpense: { enabled: true, title: "Split", participants: [{ userId: b.userId, share: "4" }] }
    });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    const share = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: b.userId, sharedExpense: { transactionId: tx.body.transaction.id } } });
    expect((await request(app).post(`/shared-expenses/${share.sharedExpenseId}/accept`).set(bearer(b.jwt))).status).toBe(200);
    expect((await confirmed((confirm) => request(app).delete(`/transactions/${tx.body.transaction.id}`).query({ shares: "keep", ...(confirm ? { confirm } : {}) }).set(bearer(a.jwt)))).status).toBe(204);
    const detached = await prisma.sharedExpense.findUniqueOrThrow({ where: { id: share.sharedExpenseId } });
    expect(detached).toMatchObject({ transactionId: null, ownerUserId: a.userId, originGroupId: groupId, originCategoryId: categoryId });

    const group = await request(app).delete(`/groups/${groupId}`).set(bearer(a.jwt));
    const category = await request(app).delete(`/categories/${categoryId}`).set(bearer(a.jwt));

    expect(group.status).toBe(409);
    expect(group.body.message).toBe(GROUP_MESSAGE);
    expect(category.status).toBe(409);
    expect(category.body.message).toBe(CATEGORY_MESSAGE);
    expect(await prisma.group.count({ where: { id: groupId } })).toBe(1);
    expect(await prisma.category.count({ where: { id: categoryId } })).toBe(1);
    expect(await prisma.sharedExpense.findUniqueOrThrow({ where: { id: share.sharedExpenseId } })).toEqual(detached);
    expect(await prisma.sharedExpenseParticipant.findUniqueOrThrow({ where: { id: share.id } })).toMatchObject({ userId: b.userId, acceptance: "accepted" });
  });

  it.each([
    ["a transaction in the group without a category", "group"],
    ["a transaction using a group category without the group", "category"]
  ])("refuses every delete path while another member owns %s, leaving everything unchanged", async (_label, link) => {
    const { groupId, categoryId } = await newGroup();
    // The API refuses a group category without its group, so the second shape can only be stored directly.
    const record = await prisma.transaction.create({
      data: {
        userId: b.userId, name: "Theirs", amount: 3, amountInPreferredCurrency: 3, type: "expense", date: new Date(),
        ...(link === "group" ? { groupId } : { categoryId })
      }
    });
    const before = await snapshot(groupId, categoryId);

    const group = await request(app).delete(`/groups/${groupId}`).set(bearer(a.jwt));

    expect(group.status).toBe(409);
    expect(group.body.message).toBe(GROUP_MESSAGE);
    if (link === "category") {
      for (const res of [
        await request(app).delete(`/categories/${categoryId}`).set(bearer(a.jwt)),
        await request(app).delete(`/v1/categories/${categoryId}`).set(bearer(a.writeKey))
      ]) {
        expect(res.status).toBe(409);
        expect(res.body.message).toBe(CATEGORY_MESSAGE);
      }
      const mcp = await mcpDeleteCategory(a, categoryId);
      expect(mcp.isError).toBe(true);
      expect(mcp.content[0]?.text).toContain(CATEGORY_MESSAGE);
    }
    expect(await snapshot(groupId, categoryId)).toEqual(before);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: record.id } })).toEqual(record);
  });

  it("archives instead on REST and MCP, keeping every record", async () => {
    const { groupId, categoryId } = await newGroup();
    await createTransaction(b, groupId, categoryId);

    expect((await request(app).post(`/categories/${categoryId}/archive`).set(bearer(a.jwt))).status).toBe(200);
    const mcp = await a.mcp.callTool({ name: "set_group_archived", arguments: { id: groupId, archived: true } });

    expect(mcp.isError).toBeFalsy();
    expect(await prisma.category.findUniqueOrThrow({ where: { id: categoryId } })).toMatchObject({ isArchived: true });
    expect(await prisma.group.findUniqueOrThrow({ where: { id: groupId } })).toMatchObject({ isArchived: true });
    expect(await prisma.transaction.count({ where: { groupId, categoryId } })).toBe(1);
  });

  it("keeps an archived group category on the member's transaction through unrelated edits, hides it from others and blocks new use", async () => {
    const { groupId, categoryId } = await newGroup();
    const created = await createTransaction(b, groupId, categoryId);
    const txId = created.body.transaction.id as string;
    await request(app).post(`/categories/${categoryId}/archive`).set(bearer(a.jwt));

    const read = await request(app).get(`/transactions/${txId}`).set(bearer(b.jwt));
    expect(read.body.transaction.category).toMatchObject({ id: categoryId, name: "Food", isArchived: true });

    const edit = await request(app).put(`/transactions/${txId}`).set(bearer(b.jwt)).send({ name: "Lunch" });
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: txId } })).toMatchObject({ name: "Lunch", categoryId });

    expect((await request(app).get(`/transactions/${txId}`).set(bearer(c.jwt))).status).toBe(404);
    expect((await request(app).get(`/transactions/${txId}`).set(bearer(a.jwt))).status).toBe(404);
    expect((await createTransaction(b, groupId, categoryId)).status).toBe(400);
  });

  it("clears the group category when the group is removed, keeps a supplied personal category, and rejects a group category without a group", async () => {
    const { groupId, categoryId } = await newGroup();
    const personal = await request(app).post("/categories").set(bearer(b.jwt)).send({ name: "Mine", type: "expense" });
    const personalId = personal.body.category.id as string;

    const cleared = (await createTransaction(b, groupId, categoryId)).body.transaction.id as string;
    const clearedRes = await request(app).put(`/transactions/${cleared}`).set(bearer(b.jwt)).send({ groupId: null });
    expect(clearedRes.status, JSON.stringify(clearedRes.body)).toBe(200);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: cleared } })).toMatchObject({ groupId: null, categoryId: null });

    const swapped = (await createTransaction(b, groupId, categoryId)).body.transaction.id as string;
    const swappedRes = await request(app)
      .put(`/transactions/${swapped}`)
      .set(bearer(b.jwt))
      .send({ groupId: null, categoryId: personalId });
    expect(swappedRes.status, JSON.stringify(swappedRes.body)).toBe(200);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: swapped } })).toMatchObject({ groupId: null, categoryId: personalId });

    const rejected = (await createTransaction(b, groupId, categoryId)).body.transaction.id as string;
    const rejectedRes = await request(app).put(`/transactions/${rejected}`).set(bearer(b.jwt)).send({ groupId: null, categoryId });
    expect(rejectedRes.status).toBe(400);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: rejected } })).toMatchObject({ groupId, categoryId });
  });

  it("rejects assigning an archived group, but keeps an archived group on the transaction through unrelated edits", async () => {
    const { groupId, categoryId } = await newGroup();
    const tx = (await createTransaction(b, groupId, categoryId)).body.transaction.id as string;
    const other = await newGroup();
    const moving = (await createTransaction(b, other.groupId, other.categoryId)).body.transaction.id as string;
    const archive = await request(app).post(`/groups/${groupId}/archive`).set(bearer(a.jwt));
    expect(archive.status, JSON.stringify(archive.body)).toBeLessThan(300);

    const edit = await request(app).put(`/transactions/${tx}`).set(bearer(b.jwt)).send({ name: "Renamed" });
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: tx } })).toMatchObject({ name: "Renamed", groupId, categoryId });

    expect((await createTransaction(b, groupId, categoryId)).status).toBe(400);
    const move = await request(app).put(`/transactions/${moving}`).set(bearer(b.jwt)).send({ groupId, categoryId });
    expect(move.status).toBe(400);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: moving } })).toMatchObject({ groupId: other.groupId });
  });

  it("allows deleting when only the deleter's own records exist, or none", async () => {
    const own = await newGroup();
    const tx = await createTransaction(a, own.groupId, own.categoryId);
    const empty = await newGroup();

    expect((await request(app).delete(`/categories/${own.categoryId}`).set(bearer(a.jwt))).status).toBe(204);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: tx.body.transaction.id } })).toMatchObject({
      categoryId: null,
      groupId: own.groupId
    });
    expect((await request(app).delete(`/groups/${own.groupId}`).set(bearer(a.jwt))).status).toBe(204);
    expect((await request(app).delete(`/groups/${empty.groupId}`).set(bearer(a.jwt))).status).toBe(204);
    expect(await prisma.group.count({ where: { id: { in: [own.groupId, empty.groupId] } } })).toBe(0);
  });

  it("deletes a personal category as before", async () => {
    const created = await request(app).post("/categories").set(bearer(a.jwt)).send({ name: "Mine", type: "expense" });
    const res = await request(app).delete(`/categories/${created.body.category.id}`).set(bearer(a.jwt));
    expect(res.status).toBe(204);
  });

  it("returns 404 to a user who cannot administer the group or category, and 404 to non-admin members", async () => {
    const { groupId, categoryId } = await newGroup();
    await createTransaction(b, groupId, categoryId);

    for (const actor of [c, b]) {
      expect((await request(app).delete(`/groups/${groupId}`).set(bearer(actor.jwt))).status).toBe(404);
      expect((await request(app).delete(`/categories/${categoryId}`).set(bearer(actor.jwt))).status).toBe(404);
    }
    expect((await mcpDeleteCategory(c, categoryId)).isError).toBe(true);
    expect(await prisma.group.count({ where: { id: groupId } })).toBe(1);
  });

  it("answers 409 retry and keeps everything when another member's record commits between the check and the delete", async () => {
    const { groupId, categoryId } = await newGroup();
    const original = prisma.$transaction.bind(prisma) as (fn: unknown, opts: unknown) => Promise<unknown>;
    let created: { id: string } | undefined;
    const spy = vi.spyOn(prisma, "$transaction").mockImplementationOnce(((fn: (tx: unknown) => Promise<unknown>, opts: unknown) =>
      original(async (tx: { group: { delete: (args: unknown) => Promise<unknown> } }) => {
        const wrapped = new Proxy(tx, {
          get(target, prop, receiver) {
            if (prop !== "group") return Reflect.get(target, prop, receiver);
            return new Proxy(target.group, {
              get(group, method, groupReceiver) {
                if (method !== "delete") return Reflect.get(group, method, groupReceiver);
                return async (args: unknown) => {
                  created = await prisma.transaction.create({
                    data: {
                      userId: b.userId, name: "Late", amount: 1, amountInPreferredCurrency: 1, type: "expense",
                      date: new Date(), groupId, categoryId
                    }
                  });
                  return group.delete(args as never);
                };
              }
            });
          }
        });
        return fn(wrapped);
      }, opts)) as never);

    const res = await request(app).delete(`/groups/${groupId}`).set(bearer(a.jwt));
    spy.mockRestore();

    expect(res.status).toBe(409);
    expect(res.body.message).toBe("Records changed at the same time. Please retry");
    expect(await prisma.group.count({ where: { id: groupId } })).toBe(1);
    expect(await prisma.category.count({ where: { id: categoryId } })).toBe(1);
    expect(await prisma.transaction.findUniqueOrThrow({ where: { id: created!.id } })).toMatchObject({
      userId: b.userId, groupId, categoryId
    });
  });

  it("smoke: a racing delete and create never lose the other member's record", async () => {
    for (let i = 0; i < 3; i += 1) {
      const { groupId, categoryId } = await newGroup();

      const [del, create] = await Promise.all([
        request(app).delete(`/groups/${groupId}`).set(bearer(a.jwt)),
        createTransaction(b, groupId, categoryId)
      ]);

      expect([204, 409]).toContain(del.status);
      if (create.status === 201) {
        expect(await prisma.transaction.findUniqueOrThrow({ where: { id: create.body.transaction.id } })).toMatchObject({ groupId });
      }
    }
  });

  it("rolls the delete back when the transaction fails after the guard passes", async () => {
    const { groupId, categoryId } = await newGroup();
    const original = prisma.$transaction.bind(prisma) as (fn: unknown, opts: unknown) => Promise<unknown>;
    const spy = vi.spyOn(prisma, "$transaction").mockImplementationOnce(((fn: (tx: unknown) => Promise<unknown>, opts: unknown) =>
      original(async (tx: unknown) => {
        await fn(tx);
        throw new Error("forced failure");
      }, opts)) as never);

    const res = await request(app).delete(`/groups/${groupId}`).set(bearer(a.jwt));
    spy.mockRestore();

    expect(res.status).toBe(500);
    expect(await prisma.group.count({ where: { id: groupId } })).toBe(1);
    expect(await prisma.category.count({ where: { id: categoryId } })).toBe(1);
  });
});
