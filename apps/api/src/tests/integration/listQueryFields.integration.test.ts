import { LIST_QUERY_FIELDS } from "@flowledger/shared";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";
import { unlistedPaths } from "../helpers/unlistedPaths.js";

// Needs Docker. Drives every list route over a real Postgres as a current group member and as a user who left the group.
let app: Express;
const callers: Record<"member" | "former member", string> = { member: "", "former member": "" };
let modelId = "";

const get = (token: string, path: string, query: object) =>
  request(app).get(path).query({ query: JSON.stringify(query) }).set("Authorization", `Bearer ${token}`);

const routes = (): [keyof typeof LIST_QUERY_FIELDS, string][] => [
  ["transactions", "/transactions"],
  ["transactions", "/transactions/summary"],
  ["importedTransactions", "/transactions/imported"],
  ["accounts", "/accounts"],
  ["categories", "/categories"],
  ["groups", "/groups"],
  ["sharedExpenses", "/shared-expenses"],
  ["notificationModels", "/notification-models"],
  ["notificationRuns", `/notification-models/${modelId}/queue`],
  ["notificationRuns", `/notification-models/${modelId}/logs`]
];

beforeAll(async () => {
  await startTestDatabase();
  ({ app } = await import("../../app.js"));
  const admin = await createAuthedUser(app);
  const member = await createAuthedUser(app);
  const former = await createAuthedUser(app);
  const as = (path: string) => request(app).post(path).set("Authorization", `Bearer ${admin.token}`);
  const group = await as("/groups").send({ name: "Home" });
  expect(group.status).toBe(201);
  const groupId = group.body.group.id as string;
  for (const user of [member, former]) {
    expect((await as(`/groups/${groupId}/members`).send({ userId: user.user.id, role: "member" })).status).toBe(201);
  }
  const removed = await request(app)
    .delete(`/groups/${groupId}/members/${former.user.id}`)
    .set("Authorization", `Bearer ${admin.token}`);
  expect(removed.status).toBeLessThan(300);
  callers.member = member.token;
  callers["former member"] = former.token;
}, 120_000);

afterAll(async () => {
  await stopTestDatabase();
});

describe.each(Object.keys(callers) as (keyof typeof callers)[])("list routes as a %s", (caller) => {
  beforeAll(async () => {
    const model = await request(app)
      .post("/notification-models")
      .set("Authorization", `Bearer ${callers[caller]}`)
      .send({ name: "Bank", code: "" });
    expect(model.status, JSON.stringify(model.body)).toBe(201);
    modelId = model.body.model.id as string;
  });

  it("answer every listed field", async () => {
    for (const [list, path] of routes()) {
      // The summary ignores sort, and `providerAccounts` is filtered through `source`, never sorted.
      for (const field of LIST_QUERY_FIELDS[list].filter((name) => name !== "providerAccounts")) {
        const res = await get(callers[caller], path, { sort: [{ field, direction: "asc" }] });
        expect(res.status, `${path} ${field}: ${JSON.stringify(res.body)}`).toBe(200);
      }
    }
  }, 120_000);

  it("refuse every unlisted relation path", async () => {
    for (const [list, path] of routes()) {
      for (const field of unlistedPaths(list)) {
        const res = await get(callers[caller], path, { where: { field, op: "=", value: "x" } });
        expect(res.status, `${path} ${field}`).toBe(400);
      }
    }
  }, 120_000);
});
