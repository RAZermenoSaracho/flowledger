import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// Needs Docker (see docs/development/testing.md). One unit of each currency in MXN; GBP has no rate.
const rates = vi.hoisted(() => ({ staleSince: null as Date | null }));
vi.mock("../../modules/currencies/services/read.service.js", async (importOriginal) => {
  const perMxn: Record<string, number> = { MXN: 1, USD: 18.5, EUR: 20 };
  const getDisplayRate = async (from: string, to: string) =>
    perMxn[from] && perMxn[to] ? { rate: perMxn[from] / perMxn[to], stale: rates.staleSince !== null, asOf: rates.staleSince } : null;
  return { ...(await importOriginal<object>()), getDisplayRate };
});

let app: Express;
let prisma: (typeof import("../../db/prisma.js"))["prisma"];

async function actor() {
  const { token, user } = await createAuthedUser(app);
  const auth = { Authorization: `Bearer ${token}` };
  const prefer = (preferredCurrency: string) => prisma.user.update({ where: { id: user.id }, data: { preferredCurrency } });
  const create = async (amount: string, executionCurrency: string, extra: object = {}) => {
    const res = await request(app)
      .post("/transactions")
      .set(auth)
      .send({ name: "tx", type: "expense", date: new Date().toISOString(), amount, executionCurrency, ...extra });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.transaction.id as string;
  };
  const update = async (id: string, body: object) => {
    const res = await request(app).put(`/transactions/${id}`).set(auth).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.transaction;
  };
  const listStatus = async (query: object) =>
    (await request(app).get("/transactions").set(auth).query({ query: JSON.stringify(query) })).status;
  const list = async (query: object) => {
    const res = await request(app).get("/transactions").set(auth).query({ query: JSON.stringify(query) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return { ids: (res.body.data as { id: string }[]).map((row) => row.id), meta: res.body.meta };
  };
  const summary = async () => (await request(app).get("/transactions/summary").set(auth)).body;
  /** A row saved before the value's currency was recorded. */
  const forgetCurrency = (id: string) => prisma.transaction.update({ where: { id }, data: { valueCurrency: null } });
  return { prefer, create, update, list, listStatus, summary, forgetCurrency };
}

beforeAll(async () => {
  await startTestDatabase();
  ({ app } = await import("../../app.js"));
  ({ prisma } = await import("../../db/prisma.js"));
}, 180_000);

afterAll(async () => {
  await stopTestDatabase();
});

describe("totals of a linked, filtered list", () => {
  it("adds each currency's original amounts apart, with and without a rate", async () => {
    const { prefer, create, summary } = await actor();
    await prefer("MXN");
    await create("10", "USD");
    await create("5.50", "USD");
    await create("3", "GBP"); // no rate: in its own currency, not in the converted total
    await create("100", "MXN", { type: "income" });

    const totals = await summary();

    expect(totals.byCurrency).toEqual([
      { currency: "GBP", income: 0, expenses: 3 },
      { currency: "MXN", income: 100, expenses: 0 },
      { currency: "USD", income: 0, expenses: 15.5 }
    ]);
    expect(totals).toMatchObject({ currency: "MXN", income: 100, expenses: 286.75, estimated: false, partial: true, excluded: ["GBP"] });
  });

  it("shows nothing, and no error, for another user's account or category", async () => {
    const owner = await actor();
    const other = await actor();
    const id = await owner.create("10", "MXN");
    const account = await prisma.account.create({
      data: { userId: (await prisma.transaction.findUniqueOrThrow({ where: { id } })).userId, name: "a", type: "cash", currency: "MXN" }
    });
    await prisma.transaction.update({ where: { id }, data: { accountId: account.id } });
    const where = { field: "accountId", op: "=", value: account.id };

    expect((await owner.list({ where })).ids).toEqual([id]);
    expect((await other.list({ where })).ids).toEqual([]);
  });
});

describe("currency of a transaction's stored value", () => {
  it("never applies another currency's rate when the amount is edited", async () => {
    const { prefer, create, update } = await actor();
    await prefer("MXN");
    const id = await create("100", "USD");
    await prefer("USD");

    const edited = await update(id, { amount: "110" });

    expect(Number(edited.amountInPreferredCurrency)).toBe(110);
    expect(edited.valueCurrency).toBe("USD");
  });

  it("keeps the value in its own currency after the preference changes", async () => {
    const { prefer, create, update } = await actor();
    await prefer("MXN");
    const id = await create("10", "USD");
    await prefer("EUR");

    const edited = await update(id, { amount: "20" });

    expect([Number(edited.amountInPreferredCurrency), edited.valueCurrency]).toEqual([370, "MXN"]);
    const typed = await update(id, { amountInPreferredCurrency: "380", valueCurrency: "MXN" });
    expect([Number(typed.amountInPreferredCurrency), typed.valueCurrency]).toEqual([380, "MXN"]);
    const unstated = await update(id, { amountInPreferredCurrency: "19" });
    expect(unstated.valueCurrency).toBe("EUR");
  });

  it("totals values of several currencies in the preferred one and says they are estimated", async () => {
    const { prefer, create, summary, forgetCurrency } = await actor();
    await prefer("MXN");
    await create("10", "USD"); // 185 MXN
    await create("100", "MXN");
    await prefer("EUR");

    expect(await summary()).toMatchObject({ currency: "EUR", expenses: 14.25, estimated: true, partial: false });

    // Unknown currency: the original 10 USD is converted, not the stored 185.
    await prefer("USD");
    const unknown = await create("10", "USD");
    await forgetCurrency(unknown);
    expect(await summary()).toMatchObject({ currency: "USD", expenses: 25.41, estimated: true });

    await create("5", "USD", { amountInPreferredCurrency: "4", valueCurrency: "GBP" });
    expect(await summary()).toMatchObject({ expenses: 25.41, partial: true, excluded: ["GBP"] });
  });

  it("is not estimated when everything is already in the preferred currency", async () => {
    const { prefer, create, summary, forgetCurrency } = await actor();
    await prefer("MXN");
    await forgetCurrency(await create("100", "MXN"));

    expect(await summary()).toMatchObject({ expenses: 100, estimated: false });
  });

  it("filters and sorts by value in the preferred currency", async () => {
    const { prefer, create, list, forgetCurrency } = await actor();
    await prefer("MXN");
    const usd = await create("10", "USD"); // 185 MXN
    const mxn = await create("100", "MXN");
    const unknown = await create("5", "EUR"); // 100 MXN stored, then forgotten
    await forgetCurrency(unknown);
    await prefer("EUR"); // 9.25, 5 and 5 EUR

    const above = await list({ where: { field: "amountInPreferredCurrency", op: ">", value: 8 } });
    expect(above.ids).toEqual([usd]);

    const sorted = await list({ sort: [{ field: "amountInPreferredCurrency", direction: "desc" }], pagination: { kind: "offset", page: 1, pageSize: 2 } });
    expect(sorted.ids[0]).toBe(usd);
    expect([mxn, unknown]).toContain(sorted.ids[1]);
    expect(sorted.meta).toMatchObject({ total: 3, pageCount: 2 });
  });

  it("says when a total uses an outdated rate", async () => {
    const { prefer, create, summary } = await actor();
    await prefer("MXN");
    await create("10", "USD");
    await prefer("EUR");
    rates.staleSince = new Date("2026-12-01T00:00:00.000Z");

    expect(await summary()).toMatchObject({ disclosures: ["stale_prices"], pricesAsOf: "2026-12-01T00:00:00.000Z" });
    rates.staleSince = null;
  });

  it("validates a sort by value and keeps it working as a later sort key", async () => {
    const { prefer, create, list, listStatus } = await actor();
    await prefer("MXN");
    const usd = await create("10", "USD"); // 185 MXN
    const mxn = await create("100", "MXN");
    const unpriced = await create("1", "GBP");
    const income = await create("1", "MXN", { type: "income" });
    const value = { field: "amountInPreferredCurrency", direction: "asc" };
    const page = { kind: "offset", page: 1, pageSize: 10 };

    expect(await listStatus({ sort: [value], pagination: { ...page, pageSize: 0 } })).toBe(400);
    expect(await listStatus({ sort: [{ ...value, direction: "up" }] })).toBe(400);
    expect((await list({ sort: [value], pagination: { ...page, pageSize: 1e9 } })).meta.pageSize).toBe(10_000);
    // Income first by type; within the expenses the value decides, with the record without one last.
    expect((await list({ sort: [{ field: "type", direction: "asc" }, value] })).ids).toEqual([income, mxn, usd, unpriced]);
  });

  it("keeps unknown-currency records under a negated value filter", async () => {
    const { prefer, create, list, forgetCurrency } = await actor();
    await prefer("MXN");
    const large = await create("500", "MXN");
    const unknown = await create("10", "MXN");
    await forgetCurrency(unknown);
    const small = await create("20", "MXN");
    await create("1", "GBP"); // no value: matches neither the filter nor its negation

    const { ids } = await list({ where: { not: { field: "amountInPreferredCurrency", op: ">", value: 100 } } });

    expect(ids.sort()).toEqual([unknown, small].sort());
    expect(ids).not.toContain(large);
  });

  it("keeps the currency of a value sent back unchanged", async () => {
    const { prefer, create, update, forgetCurrency } = await actor();
    await prefer("MXN");
    const known = await create("10", "USD");
    const unknown = await create("10", "USD");
    await forgetCurrency(unknown);
    await prefer("EUR");

    expect(await update(known, { amountInPreferredCurrency: "185", name: "n" })).toMatchObject({ valueCurrency: "MXN" });
    expect(await update(unknown, { amountInPreferredCurrency: "185", amount: "10" })).toMatchObject({ valueCurrency: null });
    expect(await update(known, { amountInPreferredCurrency: "185", amount: "12" })).toMatchObject({ valueCurrency: "MXN" });
  });
});
