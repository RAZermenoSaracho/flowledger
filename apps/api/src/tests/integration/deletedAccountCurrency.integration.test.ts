import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthedUser } from "../helpers/authTestUser.js";
import { confirmed } from "../helpers/confirmed.js";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

let app: Express;
let prisma: typeof import("../../db/prisma.js").prisma;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function session() {
  const auth = await createAuthedUser(app);
  const headers = { Authorization: `Bearer ${auth.token}` };
  const send = async (method: "get" | "post" | "put" | "patch" | "delete", url: string, body?: object) => {
    const res = await request(app)[method](url).set(headers).send(body);
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return res.body as Json;
  };
  await send("patch", "/users/me", { name: "Test", email: auth.user.email, preferredCurrency: "MXN" });
  const account = async (name: string, type: string) =>
    (await send("post", "/accounts", { name, type, currency: "MXN", ...(type === "credit_card" ? { creditLimit: "50000" } : {}) })).account.id as string;
  const figures = async () => {
    const { summary } = await send("get", "/reports/summary");
    return { expenses: summary.totalExpenses, income: summary.totalIncome, cardCredits: summary.creditCardCredits.total };
  };
  const add = (body: object) => send("post", "/transactions", { date: new Date().toISOString(), ...body });
  return { userId: auth.user.id, headers, send, account, figures, add };
}
const usd = { amount: "100", executionCurrency: "USD", accountAmount: "1700" };

describe("deleting an account keeps past report figures", () => {
  beforeAll(async () => {
    await startTestDatabase();
    ({ app } = await import("../../app.js"));
    ({ prisma } = await import("../../db/prisma.js"));
  }, 180_000);
  afterAll(stopTestDatabase);

  it.each(["credit_card", "checking"])("foreign expense on a %s", async (type) => {
    const { send, account, figures, add } = await session();
    const id = await account("A", type);
    await add({ type: "expense", name: "Hotel", accountId: id, ...usd });
    const before = await figures();
    await send("delete", `/accounts/${id}?confirm=true`);
    expect(await figures()).toEqual(before);
  });

  it("foreign income on a checking account", async () => {
    const { send, account, figures, add } = await session();
    const id = await account("A", "checking");
    await add({ type: "income", name: "Pay", accountId: id, ...usd });
    const before = await figures();
    await send("delete", `/accounts/${id}?confirm=true`);
    expect(await figures()).toEqual(before);
  });

  it.each(["source", "destination"])("foreign transfer into a card, deleting the %s account", async (leg) => {
    const { send, account, figures, add } = await session();
    const from = await account("From", "checking");
    const card = await account("Card", "credit_card");
    await add({ type: "transfer", name: "Pay", accountId: from, transferToAccountId: card, ...usd, destinationAmount: "1705" });
    const before = await figures();
    await send("delete", `/accounts/${leg === "source" ? from : card}?confirm=true`);
    expect(await figures()).toEqual(before);
  });

  it("card payment income on a deleted card stays a card credit", async () => {
    const { send, account, figures, add } = await session();
    const card = await account("Card", "credit_card");
    await add({ type: "income", name: "Payment", accountId: card, creditCardKind: "payment", ...usd });
    const before = await figures();
    await send("delete", `/accounts/${card}?confirm=true`);
    expect(await figures()).toEqual(before);
  });

  it("renaming a row of a deleted account keeps its applied amount", async () => {
    const { send, account, figures, add } = await session();
    const id = await account("A", "checking");
    const expense = await add({ type: "expense", name: "Hotel", accountId: id, ...usd });
    const before = await figures();
    await send("delete", `/accounts/${id}?confirm=true`);
    await send("put", `/transactions/${expense.transaction.id}`, { name: "Hotel 2", amount: "100", accountId: null });
    expect(await figures()).toEqual(before);
  });

  it("discloses an account deleted before its currency was kept", async () => {
    const { send, account, add } = await session();
    const id = await account("A", "checking");
    const expense = await add({ type: "expense", name: "Hotel", accountId: id, ...usd });
    expect((await send("get", "/reports/summary")).disclosures).not.toContain("deleted_account_currency_unknown");
    await send("delete", `/accounts/${id}?confirm=true`);
    await prisma.transaction.update({ where: { id: expense.transaction.id }, data: { deletedAccountCurrency: null } });
    for (const report of ["summary", "by-category", "monthly-cashflow"]) {
      expect((await send("get", `/reports/${report}`)).disclosures).toContain("deleted_account_currency_unknown");
    }
  });

  it("discloses it on the group summary and the category budgets too, without changing their figures", async () => {
    const { send, account, add } = await session();
    const id = await account("A", "checking");
    const group = (await send("post", "/groups", { name: "Trip" })).group.id as string;
    const food = (await send("post", "/categories", { name: "Food", type: "expense" })).category.id as string;
    await send("put", `/categories/${food}`, { monthlyBudget: "5000" });
    const hotel = await add({ type: "expense", name: "Hotel", accountId: id, groupId: group, ...usd });
    const dinner = await add({ type: "expense", name: "Dinner", accountId: id, categoryId: food, ...usd });
    const key = (await send("post", "/users/me/api-keys", { name: "k", allowWrite: false, lifetime: "1m" })).key as string;
    const read = async () => ({
      group: (await send("get", `/groups/${group}`)).group.summary,
      budgets: await send("get", "/categories/budgets"),
      v1: (await request(app).get("/v1/categories/budgets").set("Authorization", `Bearer ${key}`)).body as Json
    });
    const clean = await read();
    expect([clean.group.disclosures, clean.budgets.disclosures]).toEqual([[], []]);

    await send("delete", `/accounts/${id}?confirm=true`);
    await prisma.transaction.updateMany({ where: { id: { in: [hotel.transaction.id, dinner.transaction.id] } }, data: { deletedAccountCurrency: null } });
    const lost = await read();
    for (const notes of [lost.group, lost.budgets, lost.v1]) expect(notes.disclosures).toContain("deleted_account_currency_unknown");
  });

  it("says nothing about a record entered in the report currency, whose figure is exact", async () => {
    const { send, add } = await session();
    const id = (await send("post", "/accounts", { name: "USD", type: "checking", currency: "USD" })).account.id as string;
    const expense = await add({ type: "expense", name: "Local", accountId: id, amount: "100", executionCurrency: "MXN", accountAmount: "5" });
    await send("delete", `/accounts/${id}?confirm=true`);
    await prisma.transaction.update({ where: { id: expense.transaction.id }, data: { deletedAccountCurrency: null } });
    for (const report of ["summary", "by-category", "financial-overview"]) {
      expect(JSON.stringify(await send("get", `/reports/${report}`))).not.toContain("deleted_account_currency_unknown");
    }
  });

  it("keeps a shared foreign charge's share, net expense, budgets, group total and records after the account is deleted", async () => {
    const owner = await session();
    const friend = await session();
    const { user } = await friend.send("get", "/users/me");
    const friendId = user.id as string;
    await friend.send("patch", "/users/me", { name: "Friend", email: user.email, preferredCurrency: "USD" });
    const group = (await owner.send("post", "/groups", { name: "Trip", currency: "MXN" })).group.id as string;
    await owner.send("post", `/groups/${group}/members`, { userId: friendId });
    const food = (await owner.send("post", `/groups/${group}/categories`, { name: "Food", type: "expense" })).category.id as string;
    await owner.send("put", `/categories/${food}`, { monthlyBudget: "5000", monthlyBudgetCurrency: "MXN" });
    const id = await owner.account("A", "checking");
    const { transaction } = await owner.add({ type: "expense", name: "Hotel", accountId: id, groupId: group, categoryId: food, ...usd });
    await owner.send("put", `/transactions/${transaction.id}`, {
      sharedExpense: { enabled: true, title: "Hotel", participants: [{ userId: friendId, share: "50" }] }
    });
    const share = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { userId: friendId } });
    await friend.send("post", `/shared-expenses/${share.sharedExpenseId}/accept`);

    // The savings rate covers the previous month.
    const last = new Date();
    last.setUTCMonth(last.getUTCMonth() - 1, 15);
    await owner.add({ type: "income", name: "Pay", accountId: id, amount: "3400", date: last.toISOString() });
    await owner.add({ type: "expense", name: "Old hotel", accountId: id, ...usd, date: last.toISOString() });

    const month = new Date().toISOString().slice(0, 7);
    const range = `timeZone=UTC&currency=MXN&dateFrom=${month}-01&dateTo=${new Date().toISOString().slice(0, 10)}`;
    const figures = async () => {
      const personal = await owner.send("get", "/categories/budgets?timeZone=UTC");
      const groupBudgets = await owner.send("get", `/categories/budgets?groupId=${group}`);
      const records = await owner.send("get", `/reports/category-records?${range}&categoryId=${food}`);
      return {
        friendNet: (await friend.send("get", "/reports/summary?currency=USD")).summary.totalNetExpenses as number,
        net: (await owner.send("get", `/reports/summary?${range}`)).summary.totalNetExpenses as number,
        byCategory: (await owner.send("get", `/reports/by-category?${range}`)).expenseCategories.map((row: Json) => row.netExpenseTotal),
        cashflow: (await owner.send("get", `/reports/monthly-cashflow?${range}`)).cashflow.map((row: Json) => row.netExpenses),
        savingsRate: (await owner.send("get", "/reports/financial-overview?timeZone=UTC")).savingsRate as Json,
        personalLine: personal.groupSpending[0].spent as string,
        groupBudget: groupBudgets.total.spent as string,
        groupTotal: (await owner.send("get", `/groups/${group}`)).group.summary.totalExpenses as number,
        records: [records.total, ...records.lines.map((line: Json) => line.subtotal)],
        disclosures: [personal.disclosures, groupBudgets.disclosures, records.disclosures]
      };
    };
    const before = await figures();
    expect(before).toEqual({
      friendNet: 50,
      net: 850,
      byCategory: [850],
      cashflow: [850],
      savingsRate: expect.objectContaining({ status: "ok" }),
      personalLine: "850",
      groupBudget: "1700",
      groupTotal: 1700,
      records: ["850", "1700", "0", "-850", "0"],
      disclosures: [[], [], []]
    });

    await owner.send("delete", `/accounts/${id}?confirm=true`);
    expect(await figures()).toEqual(before);

    // An account deleted before its currency was kept: every one of these figures says so.
    await prisma.transaction.update({ where: { id: transaction.id }, data: { deletedAccountCurrency: null } });
    const lost = await figures();
    for (const disclosures of lost.disclosures) expect(disclosures).toEqual(["deleted_account_currency_unknown"]);
  });

  it("lists an ordinary monthly expense but not monthly settlement payments", async () => {
    const { send, add } = await session();
    for (let back = 1; back <= 3; back += 1) {
      const date = new Date();
      date.setUTCMonth(date.getUTCMonth() - back + 1, 1);
      await add({ type: "expense", name: "Payback", amount: "100", date: date.toISOString(), isSettlement: true });
      await add({ type: "expense", name: "Netflix", amount: "199", date: date.toISOString() });
    }
    expect((await send("get", "/reports/recurring-expenses")).items.map((item: Json) => item.name)).toEqual(["Netflix"]);
  });

  it("does not mark the expense estimate partial for a removed income's undated share", async () => {
    const owner = await session();
    const friend = await session();
    const { user } = await friend.send("get", "/users/me");
    const share = (originType: "income" | "expense") =>
      prisma.sharedExpense.create({
        data: {
          ownerUserId: owner.userId,
          title: "Old",
          totalAmount: "100",
          originType,
          participants: { create: { userId: user.id, participantName: "Friend", shareAmount: "40", currency: "MXN", acceptance: "accepted" } }
        }
      });
    await share("income");
    expect(await friend.send("get", "/reports/recurring-expenses")).toMatchObject({ partial: false });
    await share("expense");
    expect(await friend.send("get", "/reports/recurring-expenses")).toMatchObject({ partial: true, undatedShares: ["40 MXN"] });
  });

  it("detects the payer's net part and the participant's accepted share once, settled or not", async () => {
    const owner = await session();
    const friend = await session();
    const { user } = await friend.send("get", "/users/me");
    const ids: string[] = [];
    for (let back = 1; back <= 3; back += 1) {
      const date = new Date();
      date.setUTCMonth(date.getUTCMonth() - back + 1, 1);
      const { transaction } = await owner.add({ type: "expense", name: "Rent", amount: "1000", date: date.toISOString() });
      await owner.send("put", `/transactions/${transaction.id}`, {
        sharedExpense: { enabled: true, title: "Rent", participants: [{ userId: user.id, share: "500" }] }
      });
      ids.push((await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: transaction.id } } })).sharedExpenseId);
    }
    const amounts = async (who: typeof owner) =>
      (await who.send("get", "/reports/recurring-expenses")).items.map((item: Json) => [item.name, item.amount]);

    expect(await amounts(owner)).toEqual([["Rent", 1000]]);
    expect(await amounts(friend)).toEqual([]);

    for (const id of ids) await friend.send("post", `/shared-expenses/${id}/accept`, {});
    expect(await amounts(owner)).toEqual([["Rent", 500]]);
    expect(await amounts(friend)).toEqual([["Rent", 500]]);

    // Settle the latest month's share through the real request and approval.
    const debt = await prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpenseId: ids[0] } });
    const paid = (await friend.send("post", "/categories", { name: "Paid", type: "expense" })).category.id as string;
    await friend.send("post", `/debts/${debt.id}/settlement-request`, { amount: "500", accountId: await friend.account("B", "checking"), categoryId: paid });
    const request = await prisma.settlementRequest.findFirstOrThrow({ where: { sharedExpenseParticipantId: debt.id } });
    const salary = (await owner.send("post", "/categories", { name: "Paid back", type: "income" })).category.id as string;
    await owner.send("post", `/settlements/${request.id}/approve`, { accountId: await owner.account("B", "checking"), categoryId: salary });
    expect(await prisma.transaction.count({ where: { isSettlement: true, userId: { in: [user.id, request.creditorUserId] } } })).toBe(2);
    expect(await amounts(owner)).toEqual([["Rent", 500]]);
    expect(await amounts(friend)).toEqual([["Rent", 500]]);
  });

  it("keeps the charged amount and the disclosure when a shared foreign expense changes currency", async () => {
    const owner = await session();
    const friend = await session();
    const { user } = await friend.send("get", "/users/me");
    const food = (await owner.send("post", "/categories", { name: "Food", type: "expense" })).category.id as string;
    await owner.send("put", `/categories/${food}`, { monthlyBudget: "5000" });
    const id = await owner.account("A", "checking");
    const { transaction } = await owner.add({ type: "expense", name: "Hotel", accountId: id, categoryId: food, ...usd });
    await owner.send("put", `/transactions/${transaction.id}`, {
      sharedExpense: { enabled: true, title: "Hotel", participants: [{ userId: user.id, share: "50" }] }
    });
    const row = () => prisma.sharedExpenseParticipant.findFirstOrThrow({ where: { sharedExpense: { transactionId: transaction.id } } });
    const accept = async () => friend.send("post", `/shared-expenses/${(await row()).sharedExpenseId}/accept`);
    /** Restates the expense in another currency with half of it as the friend's share, which they accept again. */
    const move = async (executionCurrency: string, amount: string, share: string, extra: object = {}) => {
      const body = {
        executionCurrency,
        amount,
        sharedExpense: { enabled: true, title: "Hotel", participants: [{ id: (await row()).id, userId: user.id, share }] },
        ...extra
      };
      // The accepted share moves, so the owner confirms it.
      const moved = await confirmed((confirm) =>
        request(app).put(`/transactions/${transaction.id}`).set(owner.headers).send({ ...body, ...(confirm ? { confirm } : {}) })
      );
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      expect(await row()).toMatchObject({ currency: executionCurrency, acceptance: "proposed" });
      await accept();
      expect((await row()).shareAmount.toFixed()).toBe(share);
    };
    await accept();

    const month = new Date().toISOString().slice(0, 7);
    const range = `timeZone=UTC&currency=MXN&dateFrom=${month}-01&dateTo=${new Date().toISOString().slice(0, 10)}`;
    const read = async () => {
      const budgets = await owner.send("get", "/categories/budgets?timeZone=UTC");
      const report = await owner.send("get", `/reports/summary?${range}`);
      const records = await owner.send("get", `/reports/category-records?${range}&categoryId=${food}`);
      return {
        figures: [budgets.budgets[0].spent, report.summary.totalNetExpenses, records.total, ...records.lines.map((line: Json) => line.subtotal)],
        disclosures: [budgets.disclosures, report.disclosures, records.disclosures]
      };
    };
    const same = { figures: ["850", 850, "850", "1700", "0", "-850", "0"], disclosures: [[], [], []] };
    expect(await read()).toEqual(same);

    await move("EUR", "90", "45", { accountAmount: "1700" });
    expect(await read()).toEqual(same);

    // Deleted account: the charge cannot be restated any more, so it must survive the correction.
    await owner.send("delete", `/accounts/${id}?confirm=true`);
    await move("GBP", "90", "45");
    expect(await read()).toEqual(same);

    // Its currency was never kept: a further correction still says so everywhere.
    await prisma.transaction.update({ where: { id: transaction.id }, data: { deletedAccountCurrency: null } });
    await move("USD", "90", "45");
    for (const disclosures of (await read()).disclosures) expect(disclosures).toContain("deleted_account_currency_unknown");
  });

  it.each([
    ["keeps the charge when only the currency is corrected", "EUR", "100", "1700", 1700],
    ["drops the charge when the amount changes too", "EUR", "10", null, null],
    ["drops it for a new amount in the same currency", "USD", "10", null, null],
    ["is exact, with no notice, when corrected to the charge itself", "MXN", "1700", null, 1700]
  ])("%s", async (_name, executionCurrency, amount, accountAmount, total) => {
    const { send, account, add } = await session();
    const id = await account("A", "checking");
    const { transaction } = await add({ type: "expense", name: "Hotel", accountId: id, ...usd });
    await send("delete", `/accounts/${id}?confirm=true`);
    await send("put", `/transactions/${transaction.id}`, { executionCurrency, amount });

    const row = await prisma.transaction.findUniqueOrThrow({ where: { id: transaction.id } });
    expect(row.accountAmount?.toFixed() ?? null).toBe(accountAmount);
    const report = await send("get", "/reports/summary");
    // Without the charge the amount is converted at today's rate, so only the exact figures are fixed.
    if (total !== null) expect(report.summary.totalExpenses).toBe(total);
    expect(report.disclosures).not.toContain("deleted_account_currency_unknown");
  });
});
