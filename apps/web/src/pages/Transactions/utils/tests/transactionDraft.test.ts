import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Transaction } from "../../../../types/transactions.types";
import {
  draftFromTransaction,
  newTransactionDraft,
  isShareLocked,
  sumParticipantShares
} from "../transactionDraft";

const transaction = {
  id: "tx-1",
  name: "Groceries",
  amount: "42.5",
  executionCurrency: "USD",
  type: "expense",
  date: "2026-05-31T21:33:15.979Z",
  accountId: "acc-1",
  categoryId: "cat-1",
  notes: null
} as Transaction;

describe("transaction draft helpers", () => {
  const originalTz = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = "America/Mexico_City";
  });
  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it("maps a stored transaction to a draft with empty strings for unset ids", () => {
    expect(draftFromTransaction(transaction)).toEqual({
      name: "Groceries",
      amount: "42.5",
      amountInPreferredCurrency: "",
      accountAmount: "",
      destinationAmount: "",
      feeAmount: "",
      feeCurrency: "",
      executionCurrency: "USD",
      type: "expense",
      date: "2026-05-31T15:33",
      accountId: "acc-1",
      transferToAccountId: "",
      categoryId: "cat-1",
      expenseOffsetCategoryId: "",
      creditCardKind: "",
      groupId: "",
      isSettlement: false,
      notes: "",
      isShared: false,
      sharedTitle: "",
      participants: []
    });
  });

  it("maps a shared expense to the sharing fields", () => {
    const draft = draftFromTransaction({
      ...transaction,
      sharedExpense: {
        title: "Split",
        participants: [
          {
            id: "p1",
            userId: "u2",
            participantName: "Sam",
            shareAmount: "20",
            paidAmount: "5",
            status: "partial",
            acceptance: "accepted"
          },
          {
            id: "p2",
            userId: null,
            participantName: "Pat",
            shareAmount: "5",
            paidAmount: "0",
            status: "pending",
            acceptance: "accepted"
          }
        ]
      }
    } as unknown as Transaction);

    expect(draft.isShared).toBe(true);
    expect(draft.sharedTitle).toBe("Split");
    expect(draft.participants).toEqual([
      {
        draftId: "p1",
        id: "p1",
        userId: "u2",
        participantName: "Sam",
        source: "app",
        shareAmount: "20",
        paidAmount: "5",
        status: "partial",
        acceptance: "accepted"
      },
      {
        draftId: "p2",
        id: "p2",
        userId: null,
        participantName: "Pat",
        source: "manual",
        shareAmount: "5",
        paidAmount: "0",
        status: "pending",
        acceptance: "accepted"
      }
    ]);
  });

  it("builds a new draft with defaults overlaid by the prefill", () => {
    const draft = newTransactionDraft("USD", "2026-11-05T21:07", {
      name: "Lunch",
      type: "income"
    });
    expect(draft).toMatchObject({
      name: "Lunch",
      type: "income",
      executionCurrency: "USD",
      date: "2026-11-05T21:07",
      amount: "",
      isShared: false,
      participants: []
    });
  });

  it("sums shares, ignoring blanks and non-numbers", () => {
    const row = (shareAmount: string) => ({
      draftId: shareAmount,
      participantName: "x",
      source: "manual" as const,
      shareAmount
    });
    expect(
      sumParticipantShares([row("10"), row(""), row("abc"), row("2.5")], "USD")
    ).toBe("12.50");
  });

  it("sums crypto shares exactly", () => {
    const row = (shareAmount: string) => ({
      draftId: shareAmount,
      participantName: "x",
      source: "manual" as const,
      shareAmount
    });
    expect(sumParticipantShares([row("0.614567890123456789"), row("0.62")], "BTC")).toBe(
      "1.234567890123456789"
    );
  });

  it("locks a fully paid share and blocks removing a paid row", () => {
    const row = {
      draftId: "a",
      participantName: "A",
      source: "app" as const,
      shareAmount: "10"
    };
    expect(isShareLocked({ ...row, paidAmount: "10", status: "paid", acceptance: "accepted" })).toBe(
      true
    );
    expect(isShareLocked({ ...row, paidAmount: "10", status: "paid", acceptance: "proposed" })).toBe(
      false
    );
    expect(isShareLocked({ ...row, paidAmount: "4", status: "partial" })).toBe(
      false
    );
    expect(isShareLocked(row)).toBe(false);
  });

  it("leaves cancelled shares out, so they are not listed or sent again", () => {
    const participant = { id: "p", userId: "u", participantName: "@bea", paidAmount: "5", status: "partial" };
    const shared = (...amounts: string[]) =>
      draftFromTransaction({
        ...transaction,
        sharedExpense: { title: "T", participants: amounts.map((shareAmount, i) => ({ ...participant, id: `p${i}`, shareAmount })) }
      } as never);

    expect(shared("0", "10").participants.map((row) => row.shareAmount)).toEqual(["10"]);
    expect(shared("0").isShared).toBe(false);
  });

});
