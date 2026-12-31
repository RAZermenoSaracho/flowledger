import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker. Expected figures are written by hand from the seeded records, never derived from the response.
vi.mock("../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));
vi.mock("../../modules/currencies/services/read.service.js", async (importOriginal) => {
  const getExchangeRate = async (from: string, to: string) => (from === to ? 1 : 1.25);
  return {
    ...(await importOriginal<object>()),
    getExchangeRate,
    getDisplayRate: async (from: string, to: string) => ({ rate: await getExchangeRate(from, to), stale: false, asOf: null })
  };
});

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(async () => {
  await startTestDatabase();
  ({ app } = await import("../../app.js"));
  ({ prisma } = await import("../../db/prisma.js"));
}, 240_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await stopTestDatabase();
}, 60_000);

async function actor() {
  const { token, user } = await createAuthedUser(app);
  const send = async (method: "get" | "post" | "patch" | "put", url: string, body?: object) => {
    const res = await request(app)[method](url).set({ Authorization: `Bearer ${token}` }).send(body);
    expect(res.status, `${url} ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body as Json;
  };
  const category = async (type: string) => (await send("post", "/categories", { name: type, type })).category.id as string;
  const [spend, earn] = [await category("expense"), await category("income")];
  const account = async (type: string, initialBalance: string) =>
    (await send("post", "/accounts", { name: type, type, currency: "USD", initialBalance })).account.id as string;
  const record = (body: Json) =>
    send("post", "/transactions", {
      name: "x",
      date: "2026-11-05T12:00:00Z",
      executionCurrency: "USD",
      ...(body.type === "transfer" ? {} : { categoryId: body.type === "income" ? earn : spend }),
      ...body
    });
  const breakdown = (id: string, limit = 100) => send("get", `/accounts/${id}/breakdown?limit=${limit}`);
  return { user, token, send, account, record, breakdown, spend };
}

type Listed = [subtotal: string, rows: string[]];

/** Every line with anything in it, as `subtotal` and its rows' exact signed effects. */
const lines = (body: Json) =>
  Object.fromEntries(
    (body.lines as Json[])
      .filter((line) => line.count !== 0 && line.count !== null)
      .map((line) => [line.key, [line.subtotal, (line.rows as Json[]).map((row) => row.summed).sort()]])
  ) as Record<string, Listed>;

describe("an account balance's breakdown", () => {
  it("lists a bank account and a card, with a settlement, a fee and a foreign purchase", async () => {
    const { send, account, record, breakdown } = await actor();
    const [bank, wallet, card] = [await account("checking", "1000"), await account("cash", "500"), await account("credit_card", "0")];
    await send("put", `/accounts/${bank}`, { initialBalance: "1200" });
    await record({ type: "income", amount: "200", accountId: bank });
    await record({ type: "expense", amount: "50", accountId: bank });
    await record({ type: "expense", amount: "20", executionCurrency: "EUR", accountAmount: "23", accountId: bank });
    await record({ type: "transfer", amount: "40", accountId: wallet, transferToAccountId: bank });
    await record({ type: "transfer", amount: "100", feeAmount: "2", feeCurrency: "USD", accountId: bank, transferToAccountId: wallet });
    await record({ type: "expense", amount: "30", accountId: bank, isSettlement: true });
    await record({ type: "expense", amount: "300", accountId: card });
    await record({ type: "transfer", amount: "100", accountId: bank, transferToAccountId: card });

    const body = await breakdown(bank);
    expect(lines(body)).toEqual({
      moneyIn: ["200", ["200"]],
      moneyOut: ["-73", ["-23", "-50"]],
      transfersIn: ["40", ["40"]],
      transfersOut: ["-200", ["-100", "-100"]],
      settlements: ["-30", ["-30"]]
    });
    expect(body.lines[0]).toMatchObject({ key: "opening", subtotal: "1200", count: null, rows: [] });
    expect(body).toMatchObject({ total: "1137", rounding: "0", partial: false });
    const rows = (body.lines as Json[]).flatMap((line) => line.rows as Json[]);
    expect(rows.find((row) => row.summed === "-23")).toMatchObject({ amount: "20", currency: "EUR", applied: true });
    expect(rows.find((row) => row.note)).toMatchObject({ summed: "-100", note: "Fee of 2 USD recorded; the amount applied is not reduced again" });
    // The same number every other page shows.
    expect(Number((await send("get", "/accounts")).accounts.find((row: Json) => row.id === bank).currentBalance)).toBe(1137);

    // Paging lists fewer rows; subtotals and counts still cover every record.
    const paged = (await breakdown(bank, 1)).lines.find((line: Json) => line.key === "moneyOut");
    expect(paged).toMatchObject({ subtotal: "-73", count: 2 });
    expect(paged.rows).toHaveLength(1);

    const owed = await breakdown(card);
    expect(lines(owed)).toMatchObject({ moneyOut: ["-300", ["-300"]], transfersIn: ["100", ["100"]] });
    expect(owed.total).toBe("-200");
  });

  it.each(["checking", "investment"])("starts a %s account from the opening balance an imported history adjusted", async (type) => {
    const { user, send, breakdown, spend } = await actor();
    const link = await prisma.providerAccount.create({
      data: {
        userId: user.id, provider: "test", providerCredentialId: `${user.id}-cred`, providerAccountId: "a",
        accountMetadata: { name: "Bank", type, currency: "USD", balance: 1000 },
        lastSyncSuccessAt: new Date("2026-03-10T12:00:00Z")
      }
    });
    const id = (await send("post", "/providers/accounts/confirm", { accounts: [{ providerAccountId: link.id }] })).accounts[0].linkedAccountId as string;
    const row = await prisma.providerImportedTransaction.create({
      data: {
        userId: user.id, providerAccountRefId: link.id, provider: "test", providerCredentialId: `${user.id}-cred`, providerAccountId: "a",
        providerTransactionId: `${user.id}-old`, description: "old", amount: -50, currency: "USD",
        transactionDate: new Date("2026-03-01T00:00:00Z"), categoryId: spend, rawData: {}
      }
    });
    await send("post", `/transactions/imported/${row.id}/import`, {});

    expect((await prisma.account.findUniqueOrThrow({ where: { id } })).type).toBe(type);
    const body = await breakdown(id);
    expect(body.lines[0].subtotal).toBe("1050");
    expect(lines(body)).toMatchObject({ moneyOut: ["-50", ["-50"]] });
    expect(body.total).toBe("1000");
  });

  it("adds each holding to an investment account's cash, and never counts an unpriced one as zero", async () => {
    const { send, account, record, breakdown } = await actor();
    const [bank, broker] = [await account("checking", "5000"), await account("investment", "500")];
    await record({ type: "transfer", amount: "1000", accountId: bank, transferToAccountId: broker });
    await record({ type: "transfer", amount: "200", accountId: broker, transferToAccountId: bank });
    await send("patch", `/accounts/${broker}/holdings`, {
      upsert: [
        { kind: "stock", code: "VTI", quantity: "10", manualUnitPrice: "5", manualPriceCurrency: "USD" },
        { kind: "other", name: "Flat", quantity: "2", manualUnitPrice: "100", manualPriceCurrency: "EUR" },
        { kind: "stock", code: "AAPL", exchange: "XNGS", quoteCurrency: "USD", quantity: "2" }
      ]
    });

    const body = await breakdown(broker);
    expect(lines(body)).toMatchObject({ transfersIn: ["1000", ["1000"]], transfersOut: ["-200", ["-200"]] });
    expect(body).toMatchObject({ cash: "1300", cashRounding: "0", total: "1600", rounding: "0", partial: true, disclosures: ["rates_missing"] });
    expect((body.holdings as Json[]).map(({ label, quantity, unitPrice, priceCurrency, rate, value, missingReason }) =>
      [label, quantity, unitPrice, priceCurrency, rate, value, missingReason]).sort()).toEqual([
      ["AAPL", "2", null, null, null, null, "price_unavailable"],
      ["Flat", "2", "100", "EUR", "1.25", "250.00", null],
      ["VTI", "10", "5", "USD", null, "50.00", null]
    ]);
    expect((await send("get", `/accounts/${broker}/holdings`)).valuation.value).toBe("1600.00");
  });

  it("counts a refund, a settlement received and a transfer in from another currency", async () => {
    const { send, account, record, breakdown } = await actor();
    const bank = await account("checking", "100");
    const euros = (await send("post", "/accounts", { name: "Euros", type: "cash", currency: "EUR", initialBalance: "50" })).account.id as string;
    const spend = (await send("post", "/categories", { name: "Refunded", type: "expense" })).category.id as string;
    await record({ type: "income", amount: "15", accountId: bank, expenseOffsetCategoryId: spend });
    await record({ type: "income", amount: "25", accountId: bank, isSettlement: true });
    await record({ type: "transfer", amount: "10", executionCurrency: "EUR", destinationAmount: "12.5", accountId: euros, transferToAccountId: bank });

    const body = await breakdown(bank);
    expect(lines(body)).toEqual({ moneyIn: ["15", ["15"]], settlements: ["25", ["25"]], transfersIn: ["12.5", ["12.5"]] });
    expect(body).toMatchObject({ total: "152.5", uncounted: 0 });
  });

  it("names the rounding of holdings shown one by one", async () => {
    const { send, account, breakdown } = await actor();
    const broker = await account("investment", "0");
    const half = (name: string) => ({ kind: "other", name, quantity: "1", manualUnitPrice: "0.005", manualPriceCurrency: "USD" });
    await send("patch", `/accounts/${broker}/holdings`, { upsert: [half("a"), half("b")] });

    const body = await breakdown(broker);
    expect((body.holdings as Json[]).map((holding) => holding.value)).toEqual(["0.01", "0.01"]);
    expect(body).toMatchObject({ cash: "0", total: "0.01", rounding: "-0.01" });
  });

  it("answers the same not found for another user's account, over /v1 too", async () => {
    const owner = await actor();
    const stranger = await actor();
    const id = await owner.account("checking", "1");
    for (const url of [`/accounts/${id}/breakdown`, "/accounts/missing/breakdown"]) {
      const res = await request(app).get(url).set({ Authorization: `Bearer ${stranger.token}` });
      expect(res.status).toBe(404);
    }
    const { key } = await owner.send("post", "/users/me/api-keys", { name: "k", allowWrite: false });
    const res = await request(app).get(`/v1/accounts/${id}/breakdown`).set({ Authorization: `Bearer ${key}` });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.total).toBe("1");
  });
});
