import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Cross-module integration test: needs Docker. Cash of an investment account is its balance, counted once everywhere.
let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

beforeAll(async () => {
  await startTestDatabase();
  ({ app } = await import("../../app.js"));
  ({ prisma } = await import("../../db/prisma.js"));
}, 180_000);

afterAll(async () => {
  await stopTestDatabase();
}, 60_000);

async function actor() {
  const { token, user } = await createAuthedUser(app);
  const auth = { Authorization: `Bearer ${token}` };
  const send = async (method: "get" | "post" | "put" | "patch" | "delete", path: string, body?: object, status?: number) => {
    const response = await request(app)[method](path).set(auth).send(body);
    expect(response.status, `${method} ${path} ${JSON.stringify(response.body)}`).toBe(
      status ?? (method === "post" ? 201 : method === "delete" ? 204 : 200)
    );
    return response.body;
  };
  const account = async (type: string, initialBalance: string, extra: object = {}) =>
    (await send("post", "/accounts", { name: `${type} ${Math.random()}`, type, currency: "USD", initialBalance, ...extra }))
      .account.id as string;
  const listed = async (id: string) =>
    (await send("get", "/accounts")).accounts.find((row: { id: string }) => row.id === id);
  return { auth, user, send, account, listed };
}

const stock = { kind: "stock", code: "ACME", quantity: "50", manualUnitPrice: "100", manualPriceCurrency: "USD" };

describe("native cash of investment accounts", () => {
  it("counts cash once in the list, holdings, goal, net worth and allocation through transfers, edits and deletions", async () => {
    const { send, account, listed } = await actor();
    const bank = await account("checking", "10000");
    const broker = await account("investment", "0");
    await send("patch", `/accounts/${broker}/holdings`, { upsert: [stock] });
    await send("put", `/accounts/${broker}`, { goalAmount: "16000" });

    async function check(bankBalance: number, cash: string, value: string) {
      expect(Number((await listed(bank)).currentBalance)).toBe(bankBalance);
      const row = await listed(broker);
      expect(Number(row.currentBalance)).toBe(Number(cash));
      expect(row.holdingsValuation).toMatchObject({ cash, value, status: "complete" });
      expect(Number(row.goal.current)).toBe(Number(value));
      expect((await send("get", `/accounts/${broker}/holdings`)).valuation).toMatchObject({ cash, value });
      // The transfer only moves money between the two, so net worth never changes.
      expect(Number((await send("get", "/reports/financial-overview?timeZone=UTC")).netWorth.total)).toBe(15000);
      const allocation = await send("get", "/reports/asset-allocation");
      expect(allocation).toMatchObject({ total: Number(value), partial: false, negativeCash: [] });
      expect(allocation.rows).toEqual(
        expect.arrayContaining(
          Number(cash) > 0
            ? [expect.objectContaining({ kind: "fiat", value: Number(cash) }), expect.objectContaining({ kind: "stock", value: 5000 })]
            : [expect.objectContaining({ kind: "stock", value: 5000 })]
        )
      );
    }

    await check(10000, "0.00", "5000.00");
    const { transaction } = await send("post", "/transactions", {
      name: "Fund", type: "transfer", date: "2026-11-01T12:00:00Z", accountId: bank, transferToAccountId: broker, amount: "3000"
    });
    await check(7000, "3000.00", "8000.00");
    await send("put", `/transactions/${transaction.id}`, { amount: "2000" });
    await check(8000, "2000.00", "7000.00");
    await send("delete", `/transactions/${transaction.id}`);
    await check(10000, "0.00", "5000.00");
    expect((await send("get", `/accounts/${broker}/holdings`)).holdings).toHaveLength(1);
  });

  it("shows and discloses negative cash, and counts an account that only has cash", async () => {
    const { send, account, listed } = await actor();
    const broker = await account("investment", "0");
    await send("patch", `/accounts/${broker}/holdings`, { upsert: [stock] });
    const coins = await account("crypto", "500");
    await send("post", "/transactions", {
      name: "Fee", type: "expense", date: "2026-11-01T12:00:00Z", accountId: broker, amount: "100"
    });

    expect((await listed(broker)).holdingsValuation).toMatchObject({ cash: "-100.00", value: "4900.00" });
    expect((await listed(coins)).holdingsValuation).toMatchObject({ cash: "500.00", value: "500.00", status: "empty" });
    const overview = await send("get", "/reports/financial-overview?timeZone=UTC");
    expect(Number(overview.netWorth.total)).toBe(5400);
    expect(overview.disclosures).toContain("negative_account_cash");
    expect(overview.disclosures).not.toContain("investment_without_holdings");
    const allocation = await send("get", "/reports/asset-allocation");
    expect(allocation).toMatchObject({ total: 5500, partial: true, accountsWithoutHoldings: [] });
    expect(allocation.negativeCash).toEqual([(await listed(broker)).name]);
  });

  it("refuses own-currency cash as a holding, on holdings writes and account currency changes", async () => {
    const { send, account, listed } = await actor();
    const broker = await account("investment", "100");
    const rejected = await send("patch", `/accounts/${broker}/holdings`, { upsert: [{ kind: "fiat", code: "USD", quantity: "10" }] }, 400);
    expect(rejected.issues.fieldErrors["upsert.0.code"]).toBeDefined();
    await send("patch", `/accounts/${broker}/holdings`, { upsert: [{ kind: "fiat", code: "EUR", quantity: "10" }] });
    const changed = await send("put", `/accounts/${broker}`, { currency: "EUR" }, 400);
    expect(changed.issues.fieldErrors.currency).toBeDefined();
    expect(await listed(broker)).toMatchObject({ currency: "USD" });

    const [euros] = (await send("get", `/accounts/${broker}/holdings`)).holdings;
    const other = await account("investment", "0");
    await send("put", `/accounts/${other}`, { name: "Not mine to empty", removeHoldingIds: [euros.id] }, 404);
    // A request refused after the removal keeps the holding.
    await send("put", `/accounts/${broker}`, { currency: "EUR", goalAmount: "1.001", removeHoldingIds: [euros.id] }, 400);
    expect((await listed(broker)).holdingsValuation.holdingCount).toBe(1);
    await send("put", `/accounts/${broker}`, { currency: "EUR", removeHoldingIds: [euros.id] });
    expect(await listed(broker)).toMatchObject({ currency: "EUR", holdingsValuation: { cash: "100.00", holdingCount: 0 } });
  });

  it("still reads a stored own-currency cash holding, counted apart, which can only be removed", async () => {
    const { send, account, listed, user } = await actor();
    const broker = await account("investment", "0");
    const stored = await prisma.holding.create({
      data: { userId: user.id, accountId: broker, kind: "fiat", code: "USD", quantity: "1000" }
    });
    expect((await listed(broker)).holdingsValuation).toMatchObject({ cash: "0.00", value: "1000.00" });
    await send("patch", `/accounts/${broker}/holdings`, { upsert: [{ id: stored.id, quantity: "2000" }] }, 400);
    await send("patch", `/accounts/${broker}/holdings`, { remove: [stored.id] });
    expect((await listed(broker)).holdingsValuation).toMatchObject({ value: "0.00", holdingCount: 0 });
  });
});
