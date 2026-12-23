import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../../../tests/helpers/authTestUser.js";
import {
  startTestDatabase,
  stopTestDatabase
} from "../../../tests/helpers/testDatabase.js";

// NOT run in this sandbox (no Docker) — see docs/development/testing.md.
let app: Express;

describe("/reports routes", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../../app.js"));
  }, 120_000);

  afterAll(async () => {
    await stopTestDatabase();
  });

  it("requires authentication", async () => {
    const response = await request(app).get("/reports/summary");
    expect(response.status).toBe(401);
  });

  it("returns a zeroed summary for a user with no transactions", async () => {
    const { token } = await createAuthedUser(app);

    const response = await request(app)
      .get("/reports/summary")
      .set("Authorization", `Bearer ${token}`)
      .query({ currency: "USD" });

    expect(response.status).toBe(200);
    expect(response.body.summary).toMatchObject({
      totalIncome: 0,
      totalExpenses: 0,
      currentBalance: 0
    });
  });

  it("reflects a created transaction in the by-category and monthly-cashflow reports", async () => {
    const { token } = await createAuthedUser(app);

    const categoryResponse = await request(app)
      .post("/categories")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Salary", type: "income" });
    const categoryId = categoryResponse.body.category.id as string;

    await request(app)
      .post("/transactions")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: "Paycheck",
        amount: "1000",
        type: "income",
        date: "2024-01-15",
        categoryId
      });

    const byCategoryResponse = await request(app)
      .get("/reports/by-category")
      .set("Authorization", `Bearer ${token}`)
      .query({ currency: "USD" });
    expect(byCategoryResponse.status).toBe(200);
    expect(byCategoryResponse.body.incomeCategories).toHaveLength(1);

    const cashflowResponse = await request(app)
      .get("/reports/monthly-cashflow")
      .set("Authorization", `Bearer ${token}`)
      .query({ currency: "USD" });
    expect(cashflowResponse.status).toBe(200);
    expect(cashflowResponse.body.cashflow).toHaveLength(1);
    expect(cashflowResponse.body.cashflow[0]).toMatchObject({ income: 1000 });
  });

  describe("monthly-cashflow timeZone", () => {
    async function seedBoundaryTransaction() {
      const { token } = await createAuthedUser(app);
      await request(app)
        .post("/transactions")
        .set("Authorization", `Bearer ${token}`)
        .send({
          name: "Boundary",
          amount: "100",
          type: "income",
          date: "2026-06-01T03:00:00.000Z"
        });
      return token;
    }

    it("buckets by the requested timeZone and defaults to UTC", async () => {
      const token = await seedBoundaryTransaction();
      const get = (query: Record<string, string>) =>
        request(app)
          .get("/reports/monthly-cashflow")
          .set("Authorization", `Bearer ${token}`)
          .query({ currency: "USD", ...query });

      const local = await get({ timeZone: "America/Mexico_City" });
      expect(local.status).toBe(200);
      expect(local.body.cashflow.map((row: { month: string }) => row.month)).toEqual(["2026-05"]);

      const utc = await get({});
      expect(utc.body.cashflow.map((row: { month: string }) => row.month)).toEqual(["2026-06"]);
    });

    it("rejects an invalid timeZone with 400", async () => {
      const { token } = await createAuthedUser(app);
      const response = await request(app)
        .get("/reports/monthly-cashflow")
        .set("Authorization", `Bearer ${token}`)
        .query({ currency: "USD", timeZone: "Not/AZone" });
      expect(response.status).toBe(400);
    });
  });

  describe("financial-overview", () => {
    it("requires authentication and rejects a bad timeZone", async () => {
      expect((await request(app).get("/reports/financial-overview")).status).toBe(401);
      const { token } = await createAuthedUser(app);
      const response = await request(app)
        .get("/reports/financial-overview")
        .set("Authorization", `Bearer ${token}`)
        .query({ timeZone: "Not/AZone" });
      expect(response.status).toBe(400);
    });

    it("returns only the signed-in user's data", async () => {
      const owner = await createAuthedUser(app);
      const other = await createAuthedUser(app);
      await request(app)
        .post("/accounts")
        .set("Authorization", `Bearer ${owner.token}`)
        .send({ name: "Main", type: "checking", currency: "USD", initialBalance: "500" });

      const mine = await request(app)
        .get("/reports/financial-overview")
        .set("Authorization", `Bearer ${owner.token}`);
      const theirs = await request(app)
        .get("/reports/financial-overview")
        .set("Authorization", `Bearer ${other.token}`);

      expect(mine.status).toBe(200);
      expect(mine.body.netWorth).toMatchObject({ status: "ok", total: 500, accounts: 500 });
      expect(mine.body.savingsRate.status).toBe("no_data");
      expect(theirs.body.netWorth).toMatchObject({ status: "ok", total: 0 });
    });
  });

  it("reports holdings by kind for the owner only, without archived accounts", async () => {
    const owner = await createAuthedUser(app);
    const other = await createAuthedUser(app);
    const { prisma } = await import("../../../db/prisma.js");

    async function seedHolding(userId: string, price: string, extra: { isArchived?: boolean; kind?: "etf" | "crypto" } = {}) {
      const account = await prisma.account.create({
        data: { userId, name: `Broker ${price}`, type: "investment", currency: "USD", isArchived: extra.isArchived ?? false }
      });
      await prisma.holding.create({
        data: {
          userId,
          accountId: account.id,
          kind: extra.kind ?? "etf",
          name: `Asset ${price}`,
          quantity: "1",
          manualUnitPrice: price,
          manualPriceCurrency: "USD",
          manualPricedAt: new Date()
        }
      });
    }
    await seedHolding(owner.user.id, "250");
    await seedHolding(owner.user.id, "750", { kind: "crypto" });
    await seedHolding(owner.user.id, "999", { isArchived: true });
    await seedHolding(other.user.id, "5000");

    const response = await request(app)
      .get("/reports/asset-allocation")
      .set("Authorization", `Bearer ${owner.token}`)
      .query({ currency: "USD" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      total: 1000,
      partial: false,
      rows: [
        { kind: "crypto", value: 750, percent: 75 },
        { kind: "etf", value: 250, percent: 25 }
      ]
    });
  });

  it("lists monthly expenses with the user's own share, without income, transfers or other users", async () => {
    const owner = await createAuthedUser(app);
    const other = await createAuthedUser(app);
    const { prisma } = await import("../../../db/prisma.js");
    const day = 86_400_000;

    async function seed(userId: string, name: string, type: "expense" | "income" | "transfer", amount: string) {
      const ids: string[] = [];
      for (const age of [62, 32, 2]) {
        const row = await prisma.transaction.create({
          data: { userId, name, type, amount, accountAmount: amount, amountInPreferredCurrency: amount, date: new Date(Date.now() - age * day) }
        });
        ids.push(row.id);
      }
      return ids;
    }
    for (const transactionId of await seed(owner.user.id, "Rent", "expense", "1000")) {
      await prisma.sharedExpense.create({
        data: {
          transactionId,
          ownerUserId: owner.user.id,
          title: "Rent",
          totalAmount: "1000",
          participants: { create: { participantName: "Ana", shareAmount: "400", acceptance: "accepted" } }
        }
      });
    }
    await seed(owner.user.id, "Gym", "expense", "50");
    await seed(owner.user.id, "Salary", "income", "9000");
    await seed(owner.user.id, "Gym", "income", "50"); // a refund never offsets or adds to the series
    await seed(owner.user.id, "Card payment", "transfer", "300");
    await seed(other.user.id, "Other rent", "expense", "700");

    const response = await request(app)
      .get("/reports/recurring-expenses")
      .set("Authorization", `Bearer ${owner.token}`)
      .query({ currency: "USD", timeZone: "UTC" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      partial: false,
      monthlyEstimate: 650,
      items: [
        { name: "Rent", amount: 600, occurrences: 3 },
        { name: "Gym", amount: 50, occurrences: 3 }
      ]
    });

    const invalid = await request(app)
      .get("/reports/recurring-expenses")
      .set("Authorization", `Bearer ${owner.token}`)
      .query({ timeZone: "Not/AZone" });
    expect(invalid.status).toBe(400);
  });
});
