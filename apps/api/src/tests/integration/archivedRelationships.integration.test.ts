import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see CLAUDE.local.md). Archived relationship semantics beyond the
// transaction account (covered by archivedAccountTransaction): an unchanged archived link survives unrelated edits,
// while a new or changed link to an archived record is refused, on REST, /v1 and MCP; reactivation allows it again.

let app: Express;
let server: Server;
let mcp: Client;
let jwt: string;
let key: string;
let userId: string;
let otherJwt: string;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const post = (path: string, body: object, token = jwt) => request(app).post(path).set(bearer(token)).send(body);
const id = (res: { body: Record<string, { id: string }> }, field: string) => res.body[field]!.id;
const archive = (kind: "accounts" | "categories" | "groups", recordId: string, restore = false) =>
  request(app).post(`/${kind}/${recordId}/${restore ? "restore" : "archive"}`).set(bearer(jwt));
const tool = async (name: string, args: Record<string, unknown>) =>
  (await mcp.callTool({ name, arguments: args })) as { isError?: boolean };

type Surface = [name: string, send: (txId: string, body: Record<string, unknown>) => Promise<boolean>];
const surfaces: Surface[] = [
  ["REST", async (txId, body) => (await request(app).put(`/transactions/${txId}`).set(bearer(jwt)).send(body)).status === 200],
  ["/v1", async (txId, body) => (await request(app).put(`/v1/transactions/${txId}`).set(bearer(key)).send(body)).status === 200],
  ["MCP", async (txId, body) => !(await tool("update_transaction", { id: txId, ...body })).isError]
];

describe("archived relationships", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    const auth = await createAuthedUser(app);
    ({ token: jwt } = auth);
    userId = auth.user.id;
    otherJwt = (await createAuthedUser(app)).token;
    key = (await post("/users/me/api-keys", { name: "k", allowWrite: true, lifetime: "1m" })).body.key;
    mcp = new Client({ name: "test", version: "1.0.0" });
    await mcp.connect(new StreamableHTTPClientTransport(new URL(`${loopbackOrigin(server)}/mcp`), { requestInit: { headers: bearer(key) } }));
  }, 180_000);

  afterAll(async () => {
    await mcp?.close();
    await new Promise((resolve) => server?.close(resolve));
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  const newAccount = async (name = "Acc") => id(await post("/accounts", { name, type: "checking", currency: "USD" }), "account");
  const newCategory = async (name: string, type = "expense") => id(await post("/categories", { name, type }), "category");
  const base = { amount: "10", date: "2026-11-05", executionCurrency: "USD" };

  describe.each(surfaces)("transaction category links on %s", (_surface, update) => {
    it.each([
      ["categoryId", "expense"],
      ["expenseOffsetCategoryId", "income"]
    ])("%s: unchanged archived accepted, changed to archived rejected, reactivated accepted", async (field, type) => {
      const accountId = await newAccount();
      const stored = await newCategory(`stored-${field}`);
      const target = await newCategory(`target-${field}`);
      const categoryId = field === "categoryId" ? stored : await newCategory(`inc-${field}`, "income");
      const tx = await post("/transactions", { ...base, name: "T", type, accountId, categoryId, ...(field === "expenseOffsetCategoryId" ? { expenseOffsetCategoryId: stored } : {}) });
      expect(tx.status, JSON.stringify(tx.body)).toBe(201);
      const txId = id(tx, "transaction");
      await archive("categories", stored);
      await archive("categories", target);

      expect(await update(txId, { name: "Renamed", [field]: stored })).toBe(true);
      expect(await update(txId, { [field]: target })).toBe(false);
      expect(await update(txId, { name: "Again" })).toBe(true);
      await archive("categories", target, true);
      expect(await update(txId, { [field]: target })).toBe(true);
      expect(await prisma.transaction.findUniqueOrThrow({ where: { id: txId } })).toMatchObject({ [field]: target });
    });

    it("group category and group offset category: resending an unchanged archived link works, creating with one is rejected", async () => {
      const accountId = await newAccount();
      const groupId = id(await post("/groups", { name: "Trip" }), "group");
      const cat = id(await post(`/groups/${groupId}/categories`, { name: "Food", type: "expense" }), "category");
      const inc = id(await post(`/groups/${groupId}/categories`, { name: "Refund", type: "income" }), "category");
      const tx = await post("/transactions", { ...base, name: "G", type: "income", accountId, groupId, categoryId: inc, expenseOffsetCategoryId: cat });
      expect(tx.status, JSON.stringify(tx.body)).toBe(201);
      const txId = id(tx, "transaction");
      await archive("categories", cat);
      await archive("categories", inc);

      expect(await update(txId, { name: "x", categoryId: inc, expenseOffsetCategoryId: cat })).toBe(true);
      const created = await post("/transactions", { ...base, name: "N", type: "income", accountId, groupId, categoryId: inc });
      expect(created.status).toBe(400);

      await archive("groups", groupId);
      expect(await update(txId, { name: "in archived group", categoryId: inc, expenseOffsetCategoryId: cat })).toBe(true);
      await archive("groups", groupId, true);
    });
  });

  it("tenant isolation: another user's category is still rejected even when it is the 'unchanged' value", async () => {
    const accountId = await newAccount();
    const foreign = id(await post("/categories", { name: "Theirs", type: "expense" }, otherJwt), "category");
    const tx = id(await post("/transactions", { ...base, name: "T", type: "expense", accountId }), "transaction");
    const res = await request(app).put(`/transactions/${tx}`).set(bearer(jwt)).send({ categoryId: foreign });
    expect(res.status).toBe(400);
    const missing = await request(app).put(`/transactions/${tx}`).set(bearer(jwt)).send({ categoryId: "does-not-exist" });
    expect(missing.status).toBe(400);
    expect(missing.body.message ?? missing.body.error).toEqual(res.body.message ?? res.body.error);
  });

  describe("imported transactions", () => {
    let n = 0;
    const seed = async (categoryId: string | null, accountId: string | null) => {
      n += 1;
      const pa = await prisma.providerAccount.create({
        data: { userId, provider: "test", providerCredentialId: `c${n}`, providerAccountId: `pa${n}`, accountId }
      });
      return prisma.providerImportedTransaction.create({
        data: {
          userId, provider: "test", providerCredentialId: `c${n}`, providerAccountId: `pa${n}`, providerAccountRefId: pa.id,
          providerTransactionId: `t${n}`, description: "Imp", amount: -5, currency: "USD", transactionDate: new Date("2024-01-15"), categoryId, rawData: {}
        }
      });
    };

    it("staged row: unchanged archived category accepted on edit, changed or imported rejected, reactivated accepted (REST and MCP)", async () => {
      const stored = await newCategory("staged");
      const other = await newCategory("staged-other");
      const row = await seed(stored, await newAccount());
      await archive("categories", stored);
      await archive("categories", other);

      const patch = (body: object) => request(app).patch(`/transactions/imported/${row.id}`).set(bearer(jwt)).send(body);
      expect((await patch({ categoryId: stored })).status).toBe(200);
      expect((await tool("update_imported_transaction", { id: row.id, categoryId: stored })).isError).toBeFalsy();
      expect((await patch({ categoryId: other })).status).toBe(400);
      expect((await tool("update_imported_transaction", { id: row.id, categoryId: other })).isError).toBe(true);
      expect((await request(app).post(`/transactions/imported/${row.id}/import`).set(bearer(jwt)).send({})).status).toBe(400);
      expect((await tool("import_imported_transactions", { ids: [row.id] })).isError).toBe(true);
      await archive("categories", other, true);
      expect((await patch({ categoryId: other })).status).toBe(200);
    });

    it("rejects importing a row linked to an archived account on REST (single and batch) and MCP, and imports after restore", async () => {
      const category = await newCategory("imp-cat");
      const accountId = await newAccount("Linked");
      const row = await seed(category, accountId);
      await archive("accounts", accountId);

      expect((await post(`/transactions/imported/${row.id}/import`, {})).status).toBe(400);
      expect((await post("/transactions/imported/batch-import", { selection: { mode: "ids", ids: [row.id] } })).status).toBe(400);
      expect((await tool("import_imported_transactions", { ids: [row.id] })).isError).toBe(true);
      expect(await prisma.transaction.count({ where: { userId, accountId } })).toBe(0);

      await archive("accounts", accountId, true);
      expect((await post(`/transactions/imported/${row.id}/import`, {})).status).toBe(201);
    });

    it("rejects linking a provider account to an archived account, and to another user's account with the same 404 as a missing one", async () => {
      const accountId = await newAccount("ToLink");
      const pa = await prisma.providerAccount.create({
        data: { userId, provider: "test", providerCredentialId: "link", providerAccountId: "link" }
      });
      const link = (target: string) => post("/providers/accounts/confirm", { accounts: [{ providerAccountId: pa.id, accountId: target }] });
      await archive("accounts", accountId);
      expect((await link(accountId)).status).toBe(400);
      await archive("accounts", accountId, true);
      const foreign = id(await post("/accounts", { name: "Theirs", type: "checking", currency: "USD" }, otherJwt), "account");
      const missing = await link("does-not-exist");
      const theirs = await link(foreign);
      expect(theirs.status).toBe(missing.status);
      expect(theirs.status).toBe(404);
      expect((await link(accountId)).status).toBeLessThan(300);
    });
  });

  describe("notification model bindings", () => {
    const slots = [
      { key: "card", kind: "account", label: "Card", required: false },
      { key: "cat", kind: "category", label: "Cat", required: false },
      { key: "trip", kind: "group", label: "Trip", required: false }
    ];
    const CODE = "def process(text, ctx):\n    return None";

    it.each([
      ["REST", (modelId: string, body: object) => request(app).put(`/notification-models/${modelId}`).set(bearer(jwt)).send(body).then((r) => r.status === 200)],
      ["MCP", (modelId: string, body: object) => tool("update_notification_model", { id: modelId, ...body }).then((r) => !r.isError)]
    ])("%s: unchanged archived bindings survive an update, new or changed ones are rejected, reactivation allows them", async (_name, update) => {
      const accounts = [await newAccount("B1"), await newAccount("B2")];
      const categories = [await newCategory("bc1"), await newCategory("bc2")];
      const groups = [id(await post("/groups", { name: "G1" }), "group"), id(await post("/groups", { name: "G2" }), "group")];
      const bindings = { card: accounts[0], cat: categories[0], trip: groups[0] };
      const created = await post("/notification-models", { name: "M", code: CODE, slots, bindings });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const modelId = id(created, "model");
      for (const [kind, ids] of [["accounts", accounts], ["categories", categories], ["groups", groups]] as const) {
        for (const recordId of ids) await archive(kind, recordId);
      }

      expect(await update(modelId, { name: "Renamed", slots, bindings })).toBe(true);
      expect(await update(modelId, { slots: slots.map((s) => ({ ...s, label: `${s.label}!` })) })).toBe(true);
      for (const changed of [{ card: accounts[1] }, { cat: categories[1] }, { trip: groups[1] }]) {
        expect(await update(modelId, { bindings: { ...bindings, ...changed } })).toBe(false);
      }
      expect(await prisma.notificationModel.findUniqueOrThrow({ where: { id: modelId } })).toMatchObject({ bindings });

      await archive("accounts", accounts[1]!, true);
      expect(await update(modelId, { bindings: { ...bindings, card: accounts[1] } })).toBe(true);
    });

    it("create rejects an archived binding", async () => {
      const accountId = await newAccount("CreateArch");
      await archive("accounts", accountId);
      const res = await post("/notification-models", { name: "M2", code: CODE, slots: [slots[0]], bindings: { card: accountId } });
      expect(res.status).toBe(400);
    });
  });
});
