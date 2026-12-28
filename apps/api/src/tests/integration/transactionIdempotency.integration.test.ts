import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker. Idempotent transaction creation on REST, /v1 and MCP.
let app: Express;
let server: Server;
let client: Client;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

interface Actor {
  userId: string;
  jwt: string;
  apiKey: string;
  accountId: string;
  categoryId: string;
}
let a: Actor;
let b: Actor;

type Surface = "web" | "v1" | "mcp";
type Result = { status: number; id?: string; text: string };

async function createActor(): Promise<Actor> {
  const { token: jwt, user } = await createAuthedUser(app);
  const bearer = { Authorization: `Bearer ${jwt}` };
  const account = await request(app).post("/accounts").set(bearer).send({ name: "Checking", type: "checking" });
  const category = await request(app).post("/categories").set(bearer).send({ name: "Food", type: "expense" });
  const key = await request(app).post("/users/me/api-keys").set(bearer).send({ name: "k", allowWrite: true });
  return {
    userId: user.id,
    jwt,
    apiKey: key.body.key as string,
    accountId: account.body.account.id as string,
    categoryId: category.body.category.id as string
  };
}

const body = (actor: Actor, name: string, extra: object = {}) => ({
  name,
  amount: "10",
  type: "expense",
  date: "2024-01-15",
  accountId: actor.accountId,
  categoryId: actor.categoryId,
  ...extra
});

async function create(surface: Surface, payload: object, key?: string, actor = a): Promise<Result> {
  if (surface === "mcp") {
    const result = (await client.callTool({
      name: "create_transaction",
      arguments: { ...payload, ...(key === undefined ? {} : { idempotencyKey: key }) }
    })) as { isError?: boolean; structuredContent?: { transaction: { id: string } }; content: { text: string }[] };
    const text = result.content[0]!.text;
    return { status: result.isError ? 400 : 201, id: result.structuredContent?.transaction.id, text };
  }
  const pending = request(app)
    .post(surface === "v1" ? "/v1/transactions" : "/transactions")
    .set("Authorization", `Bearer ${surface === "v1" ? actor.apiKey : actor.jwt}`);
  if (key !== undefined) pending.set("Idempotency-Key", key);
  const response = await pending.send(payload);
  return { status: response.status, id: response.body.transaction?.id, text: JSON.stringify(response.body) };
}

const named = (name: string) => prisma.transaction.count({ where: { name } });

describe("idempotent transaction creation", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
    server = app.listen(0);
    a = await createActor();
    b = await createActor();
    client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${loopbackOrigin(server)}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${a.apiKey}` } }
      })
    );
  }, 180_000);

  afterAll(async () => {
    await client?.close();
    server?.close();
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  describe.each(["web", "v1", "mcp"] as const)("%s", (surface) => {
    it("returns the original on a retry", async () => {
      const name = `retry-${surface}`;
      const first = await create(surface, body(a, name), name);
      const second = await create(surface, body(a, name), name);
      expect([first.status, second.status]).toEqual([201, 201]);
      expect(second.id).toBe(first.id);
      expect(await named(name)).toBe(1);
    });

    it("rejects the same key with a different payload", async () => {
      const name = `conflict-${surface}`;
      await create(surface, body(a, name), name);
      const second = await create(surface, body(a, name, { amount: "11" }), name);
      expect(second.status).not.toBe(201);
      if (surface !== "mcp") expect(second.status).toBe(409);
      expect(second.text).toContain("Idempotency key");
      expect(await named(name)).toBe(1);
    });

    it("creates exactly one transaction, shared expense and invitation for concurrent duplicates", async () => {
      const name = `race-${surface}`;
      const payload = body(a, name, {
        sharedExpense: {
          title: name,
          participants: [{ userId: b.userId, participantName: "Friend", shareAmount: "4" }]
        }
      });
      const invitations = () => prisma.notification.count({ where: { userId: b.userId } });
      const before = await invitations();

      const results = await Promise.all(Array.from({ length: 6 }, () => create(surface, payload, name)));

      expect(results.map((result) => result.status), results[0]!.text).toEqual(Array(6).fill(201));
      expect(new Set(results.map((result) => result.id)).size).toBe(1);
      expect(await named(name)).toBe(1);
      expect(await prisma.sharedExpense.count({ where: { title: name } })).toBe(1);
      expect(await prisma.sharedExpenseParticipant.count({ where: { sharedExpense: { title: name }, userId: b.userId } })).toBe(1);
      expect(await invitations()).toBe(before + 1);
      expect(await prisma.transactionIdempotencyKey.count({ where: { userId: a.userId, key: name } })).toBe(1);
    });
  });

  it("shares keys across surfaces of one user", async () => {
    const first = await create("web", body(a, "cross"), "cross");
    expect((await create("v1", body(a, "cross"), "cross")).id).toBe(first.id);
    expect((await create("mcp", body(a, "cross"), "cross")).id).toBe(first.id);
    expect(await named("cross")).toBe(1);
  });

  it("creates one of two concurrent requests that reuse a key with different data", async () => {
    const results = await Promise.all(
      ["1", "2", "3", "4"].map((amount) => create("web", body(a, "mixed", { amount }), "mixed"))
    );

    expect(results.map((result) => result.status).sort()).toEqual([201, 409, 409, 409]);
    expect(await named("mixed")).toBe(1);
  });

  it("replays after the account is archived", async () => {
    const bearer = { Authorization: `Bearer ${a.jwt}` };
    const account = await request(app).post("/accounts").set(bearer).send({ name: "Old", type: "checking" });
    const payload = body(a, "archived", { accountId: account.body.account.id });
    const first = await create("web", payload, "archived");
    await request(app).post(`/accounts/${account.body.account.id}/archive`).set(bearer).expect(200);

    const replay = await create("web", payload, "archived");

    expect(replay.status).toBe(201);
    expect(replay.id).toBe(first.id);
  });

  it("does not let a read-only credential replay", async () => {
    await create("web", body(a, "read-only"), "read-only");
    const key = await request(app)
      .post("/users/me/api-keys")
      .set("Authorization", `Bearer ${a.jwt}`)
      .send({ name: "reader", allowWrite: false });

    const replay = await create("v1", body(a, "read-only"), "read-only", { ...a, apiKey: key.body.key as string });

    expect(replay.status).toBe(403);
    expect(replay.id).toBeUndefined();
  });

  it("rejects a NUL character in a key as a validation error", async () => {
    const result = await create("mcp", body(a, "nul-key"), "a\u0000b");

    expect(result.status).toBe(400);
    expect(result.text).toContain("idempotencyKey");
    expect(await named("nul-key")).toBe(0);
  });

  it("scopes a key to its user", async () => {
    const mine = await create("web", body(a, "two-users"), "two-users");
    const theirs = await create("web", body(b, "two-users"), "two-users", b);
    expect(theirs.status).toBe(201);
    expect(theirs.id).not.toBe(mine.id);
  });

  it("does not consume the key of a rejected create", async () => {
    const rejected = await create("web", body(a, "rejected", { accountId: "missing" }), "rejected");
    expect(rejected.status).toBeGreaterThanOrEqual(400);
    expect((await create("web", body(a, "rejected"), "rejected")).status).toBe(201);
  });

  it("creates again after the transaction is deleted", async () => {
    const first = await create("web", body(a, "deleted"), "deleted");
    await request(app).delete(`/transactions/${first.id}`).set("Authorization", `Bearer ${a.jwt}`).expect(204);
    const second = await create("web", body(a, "deleted"), "deleted");
    expect(second.status).toBe(201);
    expect(second.id).not.toBe(first.id);
  });

  it("creates one transaction per request without a key", async () => {
    await create("web", body(a, "no-key"));
    await create("web", body(a, "no-key"));
    expect(await named("no-key")).toBe(2);
  });

  it.each(["web", "v1", "mcp"] as const)("rejects an over-long key on %s", async (surface) => {
    expect((await create(surface, body(a, "long-key"), "k".repeat(129))).status).toBe(400);
    expect(await named("long-key")).toBe(0);
  });
});
