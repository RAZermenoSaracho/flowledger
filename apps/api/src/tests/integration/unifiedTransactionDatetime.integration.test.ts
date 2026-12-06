import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test (needs Docker, see CLAUDE.local.md): bare dates are local days in the effective time zone.
let app: Express;
type Actor = Awaited<ReturnType<typeof createAuthedUser>>;
const as = (u: Actor, req: request.Test) => req.set("Authorization", `Bearer ${u.token}`);

describe("unified transaction datetime", () => {
  let mexico: Actor;
  let utc: Actor;
  const setup = new Map<string, { accountId: string; categoryId: string }>();

  async function seed(user: Actor) {
    const accountId = (await as(user, request(app).post("/accounts")).send({ name: "Cash", type: "cash", currency: "USD" })).body.account.id as string;
    const categoryId = (await as(user, request(app).post("/categories")).send({ name: "Food", type: "expense" })).body.category.id as string;
    setup.set(user.user.id, { accountId, categoryId });
  }

  async function create(user: Actor, body: Record<string, unknown>) {
    const res = await as(user, request(app).post("/transactions")).send({
      name: "t",
      amount: "1",
      type: "expense",
      ...setup.get(user.user.id),
      ...body
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.transaction as { id: string; date: string };
  }

  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    mexico = await createAuthedUser(app);
    utc = await createAuthedUser(app);
    const saved = await as(mexico, request(app).patch("/users/me")).send({
      name: mexico.user.name,
      email: mexico.user.email,
      timeZone: "America/Mexico_City"
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.user.timeZone).toBe("America/Mexico_City");
    await seed(mexico);
    await seed(utc);
  }, 120_000);

  afterAll(async () => {
    await stopTestDatabase();
  });

  it("rejects an invalid profile time zone", async () => {
    const res = await as(mexico, request(app).patch("/users/me")).send({
      name: mexico.user.name,
      email: mexico.user.email,
      timeZone: "Not/AZone"
    });
    expect(res.status).toBe(400);
  });

  it("stores a bare date at local noon in the request, profile or UTC zone", async () => {
    expect((await create(mexico, { date: "2026-11-01" })).date).toBe("2026-11-01T18:00:00.000Z");
    expect((await create(mexico, { date: "2026-11-01", timeZone: "Pacific/Tongatapu" })).date).toBe("2026-10-31T23:00:00.000Z");
    expect((await create(utc, { date: "2026-11-01" })).date).toBe("2026-11-01T12:00:00.000Z");
    expect((await create(utc, { date: "2026-11-01", timeZone: "America/Los_Angeles" })).date).toBe("2026-11-01T20:00:00.000Z");
    expect((await create(utc, { date: "2026-11-01T05:30:00-06:00" })).date).toBe("2026-11-01T11:30:00.000Z");
  });

  it("lists and buckets the first-of-month bare date on the right day and month in UTC-6", async () => {
    const summary = await as(mexico, request(app).get("/reports/summary")).query({ dateFrom: "2026-11-01", dateTo: "2026-11-01", currency: "USD" });
    expect(summary.status).toBe(200);
    expect(summary.body.summary.totalExpenses).toBe(1);

    const cashflow = await as(mexico, request(app).get("/reports/monthly-cashflow")).query({ currency: "USD" });
    const byMonth = Object.fromEntries(
      (cashflow.body.cashflow as { month: string; expenses: number }[]).map((row) => [row.month, row.expenses])
    );
    expect(byMonth["2026-11"]).toBe(1);
    expect(byMonth["2026-10"]).toBe(1);

    const query = encodeURIComponent(JSON.stringify({ where: { field: "date", op: "=", value: "2026-11-01" } }));
    const list = await as(mexico, request(app).get(`/transactions?query=${query}`));
    expect(list.status).toBe(200);
    expect((list.body.data as { date: string }[]).map((row) => row.date)).toEqual(["2026-11-01T18:00:00.000Z"]);
  });

  it("falls back to UTC days for a user with no profile zone and honors a request zone", async () => {
    const summary = await as(utc, request(app).get("/reports/summary")).query({ dateFrom: "2026-11-01", dateTo: "2026-11-01", currency: "USD" });
    expect(summary.body.summary.totalExpenses).toBe(3);
    const tonga = await as(utc, request(app).get("/reports/summary")).query({ dateFrom: "2026-11-01", dateTo: "2026-11-01", currency: "USD", timeZone: "Pacific/Tongatapu" });
    expect(tonga.body.summary.totalExpenses).toBe(0);
  });
});
