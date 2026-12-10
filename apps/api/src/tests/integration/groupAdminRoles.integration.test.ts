import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { LAST_GROUP_ADMIN_MESSAGE } from "@flowledger/shared";
import type { Express } from "express";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { loopbackOrigin } from "../helpers/loopback.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker (see CLAUDE.local.md). Proves that a group keeps at least one admin
// on REST, /v1 and MCP, and that concurrent departures or demotions by two admins cannot leave it with none.

let app: Express;
let server: Server;
let baseUrl: string;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

interface Actor {
  jwt: string;
  userId: string;
  writeKey: string;
  mcp: Client;
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function createActor(): Promise<Actor> {
  const { token: jwt, user } = await createAuthedUser(app);
  const key = await request(app).post("/users/me/api-keys").set(bearer(jwt)).send({ name: "k", allowWrite: true, lifetime: "1m" });
  const mcp = new Client({ name: "test", version: "1.0.0" });
  await mcp.connect(
    new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: bearer(key.body.key) } })
  );
  return { jwt, userId: user.id, writeKey: key.body.key, mcp };
}

async function mcpCall(actor: Actor, name: string, args: Record<string, unknown>) {
  return (await actor.mcp.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
}

async function newGroup(...members: Actor[]) {
  const res = await request(app).post("/groups").set(bearer(a.jwt)).send({ name: "Trip" });
  const groupId = res.body.group.id as string;
  for (const member of members) {
    await request(app).post(`/groups/${groupId}/members`).set(bearer(a.jwt)).send({ userId: member.userId }).expect(201);
  }
  return groupId;
}

const roles = async (groupId: string) =>
  Object.fromEntries((await prisma.groupMember.findMany({ where: { groupId } })).map((m) => [m.userId, m.role]));
const setRole = (actor: Actor, groupId: string, userId: string, role: string) =>
  request(app).patch(`/groups/${groupId}/members/${userId}`).set(bearer(actor.jwt)).send({ role });
const leave = (actor: Actor, groupId: string) =>
  request(app).delete(`/groups/${groupId}/members/${actor.userId}`).set(bearer(actor.jwt));

let a: Actor;
let b: Actor;
let c: Actor;

describe("group admin roles", () => {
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
    await Promise.all([a, b, c].map((actor) => actor?.mcp.close()));
    server?.close();
    await prisma?.$disconnect();
    await stopTestDatabase();
  });

  it("refuses the only admin leaving, being removed or demoting themself, and leaves nothing changed", async () => {
    const groupId = await newGroup(b);
    const before = await roles(groupId);

    for (const res of [await leave(a, groupId), await setRole(a, groupId, a.userId, "member")]) {
      expect(res.status).toBe(409);
      expect(res.body.message ?? res.body.error).toContain(LAST_GROUP_ADMIN_MESSAGE);
    }
    expect(await roles(groupId)).toEqual(before);
  });

  it("refuses a sole member who is the last admin leaving, without deleting the group", async () => {
    const solo = await request(app).post("/groups").set(bearer(a.jwt)).send({ name: "Solo" });
    const groupId = solo.body.group.id as string;

    expect((await leave(a, groupId)).status).toBe(409);
    expect(await prisma.group.count({ where: { id: groupId } })).toBe(1);
    expect(await prisma.groupMember.count({ where: { groupId } })).toBe(1);
  });

  it("lets the original admin leave once a second admin exists, and only admins change roles", async () => {
    const groupId = await newGroup(b, c);

    expect((await setRole(b, groupId, c.userId, "admin")).status).toBe(404);
    expect((await setRole(c, groupId, c.userId, "admin")).status).toBe(404);
    expect((await setRole(a, groupId, b.userId, "admin")).status).toBe(200);
    expect((await setRole(a, groupId, b.userId, "admin")).status).toBe(200);
    expect((await setRole(a, groupId, b.userId, "owner")).status).toBe(400);
    expect((await leave(a, groupId)).status).toBe(204);
    expect(await roles(groupId)).toEqual({ [b.userId]: "admin", [c.userId]: "member" });
    expect((await leave(b, groupId)).status).toBe(409);
  });

  it("applies the same rule on /v1 and MCP", async () => {
    const groupId = await newGroup(b);
    const v1 = (actor: Actor, method: "patch" | "delete", userId: string, body?: object) =>
      request(app)[method](`/v1/groups/${groupId}/members/${userId}`).set(bearer(actor.writeKey)).send(body);

    expect((await v1(a, "patch", a.userId, { role: "member" })).status).toBe(409);
    expect((await v1(b, "patch", b.userId, { role: "admin" })).status).toBe(404);
    expect((await v1(a, "patch", b.userId, { role: "admin" })).status).toBe(200);
    expect((await v1(a, "patch", a.userId, { role: "member" })).status).toBe(200);
    expect((await v1(b, "delete", b.userId)).status).toBe(409);

    const refused = await mcpCall(b, "update_group_member_role", { groupId, userId: b.userId, role: "member" });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toContain(LAST_GROUP_ADMIN_MESSAGE);
    expect((await mcpCall(b, "remove_group_member", { groupId })).isError).toBe(true);
    expect((await mcpCall(a, "update_group_member_role", { groupId, userId: a.userId, role: "admin" })).isError).toBe(true);
    expect((await mcpCall(b, "update_group_member_role", { groupId, userId: a.userId, role: "admin" })).isError).toBeFalsy();
    expect((await mcpCall(b, "remove_group_member", { groupId })).isError).toBeFalsy();
    expect((await mcpCall(a, "remove_group_member", { groupId })).isError).toBe(true);
    expect(await roles(groupId)).toEqual({ [a.userId]: "admin" });
  });

  it.each([
    ["leave", (groupId: string) => [leave(a, groupId), leave(b, groupId)]],
    ["demote", (groupId: string) => [setRole(a, groupId, b.userId, "member"), setRole(b, groupId, a.userId, "member")]]
  ])("never lets two admins both %s concurrently", async (_name, fire) => {
    for (let round = 0; round < 5; round += 1) {
      const groupId = await newGroup(b);
      await setRole(a, groupId, b.userId, "admin").expect(200);

      await Promise.all(fire(groupId));

      expect(await prisma.groupMember.count({ where: { groupId, role: "admin" } })).toBeGreaterThanOrEqual(1);
    }
  });
});
