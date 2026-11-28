import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see CLAUDE.local.md). Two real users (A admin, B member) and a
// stranger C prove that deleting a group or group category used by another member's records is refused on REST,
// /v1 and MCP with one message, and that nothing persisted changes.
const MESSAGE = "Other members have records in this group. Archive it instead.";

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

    for (const res of [group, category, v1]) {
      expect(res.status).toBe(409);
      expect(res.body.message ?? res.body.error).toBe(MESSAGE);
      expect(JSON.stringify(res.body)).not.toContain(groupId);
      expect(JSON.stringify(res.body)).not.toContain(categoryId);
    }
    expect(mcp.isError).toBe(true);
    expect(mcp.content[0]?.text).toContain(MESSAGE);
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

  it("never lets a delete win over a concurrent create of another member's referencing transaction", async () => {
    for (let i = 0; i < 6; i += 1) {
      const { groupId, categoryId } = await newGroup();

      const [del, create] = await Promise.all([
        request(app).delete(`/groups/${groupId}`).set(bearer(a.jwt)),
        createTransaction(b, groupId, categoryId)
      ]);

      expect([204, 409]).toContain(del.status);
      const bTransactions = await prisma.transaction.findMany({ where: { userId: b.userId, name: "Dinner", groupId } });
      if (del.status === 204) {
        expect(bTransactions).toHaveLength(0);
        expect(create.status).not.toBe(201);
      } else {
        expect(await prisma.group.count({ where: { id: groupId } })).toBe(1);
        expect(bTransactions).toHaveLength(create.status === 201 ? 1 : 0);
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
