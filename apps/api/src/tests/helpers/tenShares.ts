import type { Express } from "express";
import request from "supertest";
import { expect } from "vitest";
import { createAuthedUser } from "./authTestUser.js";

/** A signed-in user with one account and one category of each type, plus the calls the correction tests make. */
export async function correctionActor(app: Express, initialBalance = "1000") {
  const user = await createAuthedUser(app);
  const as = (req: request.Test) => req.set("Authorization", `Bearer ${user.token}`);
  const [account, expense, income] = await Promise.all([
    as(request(app).post("/accounts")).send({ name: "Cash", type: "cash", initialBalance }),
    as(request(app).post("/categories")).send({ name: "Spend", type: "expense" }),
    as(request(app).post("/categories")).send({ name: "Earn", type: "income" })
  ]);
  const accountId = account.body.account.id as string;
  const incomeId = income.body.category.id as string;
  const sum = (rows: { outstandingAmount: number | string }[]) => rows.reduce((total, row) => total + Number(row.outstandingAmount), 0);
  return {
    ...user,
    as,
    accountId,
    expense: expense.body.category.id as string,
    income: incomeId,
    balance: async () => Number((await as(request(app).get("/accounts"))).body.accounts[0].currentBalance),
    debts: async () => {
      const { body } = await as(request(app).get("/debts"));
      return { owed: sum(body.owedToMe), owesBack: sum(body.iOwe) };
    },
    report: async () => (await as(request(app).get("/reports/summary"))).body.summary,
    approve: (requestId: string, categoryId = incomeId) => as(request(app).post(`/settlements/${requestId}/approve`)).send({ accountId, categoryId })
  };
}

/** A user made by {@link correctionActor}. */
export type CorrectionActor = Awaited<ReturnType<typeof correctionActor>>;

/** One expense and one income category of the Group, which every member shares. */
export async function groupCategories(app: Express, owner: CorrectionActor, groupId: string) {
  const create = async (type: "expense" | "income") => {
    const res = await owner.as(request(app).post(`/groups/${groupId}/categories`)).send({ name: `Group ${type}`, type });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.category.id as string;
  };
  return { expense: await create("expense"), income: await create("income") };
}

/**
 * The owner's Group expense of 11000 with ten shares of 1000: two proposed, one rejected, three accepted and unpaid, one
 * that paid 400, two that paid in full by request and one the owner settled directly. The owner's account starts at 0.
 */
export async function tenShares(app: Express, date = "2024-03-10") {
  const owner = await correctionActor(app, "0");
  const people = await Promise.all(Array.from({ length: 10 }, () => correctionActor(app)));
  const groupId = (await owner.as(request(app).post("/groups")).send({ name: "Trip" })).body.group.id as string;
  for (const person of people) {
    const added = await owner.as(request(app).post(`/groups/${groupId}/members`)).send({ userId: person.user.id });
    expect(added.status, JSON.stringify(added.body)).toBeLessThan(300);
  }
  const groupCategory = await groupCategories(app, owner, groupId);
  const created = await owner.as(request(app).post("/transactions")).send({
    name: "Trip", amount: "11000", type: "expense", date, accountId: owner.accountId, groupId,
    categoryId: groupCategory.expense
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const txId = created.body.transaction.id as string;
  const shared = await owner.as(request(app).put(`/transactions/${txId}`)).send({
    sharedExpense: { enabled: true, title: "Trip", participants: people.map((person) => ({ userId: person.user.id, share: "1000" })) }
  });
  expect(shared.status, JSON.stringify(shared.body)).toBe(200);

  const { prisma } = await import("../../db/prisma.js");
  const rows = await prisma.sharedExpenseParticipant.findMany({ where: { sharedExpense: { transactionId: txId } } });
  const sharedExpenseId = rows[0]!.sharedExpenseId;
  const ids = people.map((person) => rows.find((row) => row.userId === person.user.id)!.id);
  const respond = async (index: number, answer: "accept" | "reject") => {
    const res = await people[index]!.as(request(app).post(`/shared-expenses/${sharedExpenseId}/${answer}`));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  await respond(2, "reject");
  for (let index = 3; index < 10; index++) await respond(index, "accept");
  for (const [index, amount] of [[6, "400"], [7, "1000"], [8, "1000"]] as const) {
    const person = people[index]!;
    const asked = await person.as(request(app).post(`/debts/${ids[index]}/settlement-request`))
      .send({ amount, accountId: person.accountId, categoryId: groupCategory.expense });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    const approved = await owner.approve(asked.body.settlementRequest.id, groupCategory.income);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
  }
  const settled = await owner.as(request(app).post(`/debts/${ids[9]}/settle`)).send({});
  expect(settled.status, JSON.stringify(settled.body)).toBeLessThan(300);

  const figures = async () => {
    const [{ owed, owesBack }, report, group, account] = await Promise.all([
      owner.debts(),
      owner.report(),
      owner.as(request(app).get(`/groups/${groupId}`)),
      owner.balance()
    ]);
    return { owed, owesBack, net: report.totalNetExpenses, group: group.body.group.summary.totalExpenses, account };
  };
  const others = () => Promise.all(people.map((person) => person.balance()));
  const ask = (index: number, amount: string) => {
    const person = people[index]!;
    return person.as(request(app).post(`/debts/${ids[index]}/settlement-request`))
      .send({ amount, accountId: person.accountId, categoryId: groupCategory.expense });
  };
  const approve = (requestId: string) => owner.approve(requestId, groupCategory.income);
  return { owner, people, txId, sharedExpenseId, groupId, groupCategory, ids, figures, others, ask, approve };
}
