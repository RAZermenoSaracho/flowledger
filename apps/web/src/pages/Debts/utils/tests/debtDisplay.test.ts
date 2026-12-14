import { describe, expect, it } from "vitest";
import type { Debt, PersonBalance, SettlementRequest } from "../../../../types/debts.types";
import {
  canSettleDirectly,
  isRequestable,
  pendingRequestFor,
  requestCoverage,
  availableSettlementAmount,
  debtDescription,
  debtTitle,
  displayPerson,
  hasDeletedLinkedTransaction,
  isAppliedSettlementRequest,
  otherParty,
  participantName,
  partyName,
  statusLabel,
  transactionTypeLabel,
  invitationSummary
} from "../debtDisplay";

function makeDebt(overrides: Partial<Debt> = {}): Debt {
  return {
    id: "debt-1",
    userId: "user-2",
    participantName: "Friend",
    currency: "USD",
    shareAmount: "100",
    paidAmount: "40",
    status: "partial",
    sharedExpenseId: "se-1",
    debtorUserId: "user-2",
    creditorUserId: "user-1",
    outstandingAmount: "60",
    pendingSettlementAmount: "0",
    sharedExpense: {
      id: "se-1",
      transactionId: "tx-1",
      ownerUserId: "user-1",
      title: "Dinner split",
      totalAmount: "100",
      status: "open",
      owner: { id: "user-1", username: "jane", nickname: null, displayName: "Jane" },
      transaction: { type: "expense" } as Debt["sharedExpense"]["transaction"],
      participants: [],
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-01T00:00:00.000Z"
    },
    user: { id: "user-2", username: "sam", nickname: null, displayName: "Sam" },
    settlementRequests: [],
    ...overrides
  };
}

describe("debtTitle", () => {
  it("returns the shared expense's title", () => {
    expect(debtTitle(makeDebt())).toBe("Dinner split");
  });
});

describe("participantName", () => {
  it("prefers the linked user's name over the stored participant name", () => {
    expect(participantName(makeDebt())).toBe("Sam (@sam)");
  });

  it("falls back to the stored participant name when there's no linked user", () => {
    expect(participantName(makeDebt({ user: null }))).toBe("Friend");
  });
});

describe("partyName", () => {
  it("returns undefined when userId is not given", () => {
    expect(partyName(makeDebt(), undefined)).toBeUndefined();
  });

  it("resolves the shared expense owner's name", () => {
    expect(partyName(makeDebt(), "user-1")).toBe("Jane (@jane)");
  });

  it("resolves the linked participant's name", () => {
    expect(partyName(makeDebt(), "user-2")).toBe("Sam (@sam)");
  });

  it("falls back to participantName for an unlinked manual participant matching debtor/creditor id", () => {
    const debt = makeDebt({ userId: undefined, user: null, debtorUserId: "manual-1" });
    expect(partyName(debt, "manual-1")).toBe("Friend");
  });

  it("returns undefined for an unrecognized userId", () => {
    expect(partyName(makeDebt(), "someone-else")).toBeUndefined();
  });
});

describe("otherParty", () => {
  it("resolves the creditor as the other party when the viewer is the debtor", () => {
    const result = otherParty(makeDebt(), "user-2");
    expect(result.key).toBe("user-1");
    expect(result.person?.displayName).toBe("Jane");
    expect(result.fallbackName).toBe("Jane (@jane)");
  });

  it("resolves the debtor as the other party when the viewer is the creditor", () => {
    const result = otherParty(makeDebt(), "user-1");
    expect(result.key).toBe("user-2");
    expect(result.person?.displayName).toBe("Sam");
  });

  it("falls back to a synthetic key when neither debtor/creditor id resolves", () => {
    const debt = makeDebt({
      userId: undefined,
      user: null,
      debtorUserId: null,
      creditorUserId: null,
      participantName: ""
    });
    const result = otherParty(debt, "user-1");
    expect(result.key).toBe("participant:debt-1");
    // fallbackName falls through partyName(...) ?? participantName(debt) ??
    // "Unknown user" — since participantName is "" (falsy but not nullish),
    // the `??` chain stops there rather than reaching "Unknown user".
    expect(result.fallbackName).toBe("");
  });
});

describe("displayPerson", () => {
  it("prefers the linked person's name", () => {
    const balance: PersonBalance = {
      key: "user-2",
      person: { id: "user-2", username: "sam", nickname: null, displayName: "Sam" },
      fallbackName: "Fallback",
      theyOweMe: [],
      iOweThem: [],
      theyOweMeTotal: 0,
      iOweThemTotal: 0,
      netBalance: 0
    };
    expect(displayPerson(balance)).toBe("Sam (@sam)");
  });

  it("falls back to fallbackName when there's no linked person", () => {
    const balance: PersonBalance = {
      key: "manual",
      person: null,
      fallbackName: "Fallback",
      theyOweMe: [],
      iOweThem: [],
      theyOweMeTotal: 0,
      iOweThemTotal: 0,
      netBalance: 0
    };
    expect(displayPerson(balance)).toBe("Fallback");
  });
});

describe("transactionTypeLabel", () => {
  it("labels an income transaction split", () => {
    const debt = makeDebt({
      sharedExpense: {
        ...makeDebt().sharedExpense,
        transaction: { type: "income" } as Debt["sharedExpense"]["transaction"]
      }
    });
    expect(transactionTypeLabel(debt)).toBe("income split");
  });

  it("labels an expense transaction split", () => {
    expect(transactionTypeLabel(makeDebt())).toBe("expense split");
  });
});

describe("debtDescription", () => {
  it("describes the debt from the debtor's perspective", () => {
    expect(debtDescription(makeDebt(), "user-2")).toBe(
      "Jane (@jane) · expense split · $40.00 settled of $100.00"
    );
  });

  it("describes the debt from the creditor's perspective", () => {
    expect(debtDescription(makeDebt(), "user-1")).toBe(
      "Sam (@sam) · expense split · $40.00 settled of $100.00"
    );
  });
});

describe("debtDescription on a detached shared expense", () => {
  it("uses the snapshot type and flags the deleted original", () => {
    const debt = makeDebt();
    debt.sharedExpense = { ...debt.sharedExpense, transaction: null, originType: "income", originTransactionDeleted: true };

    expect(transactionTypeLabel(debt)).toBe("income split");
    expect(debtDescription(debt, "user-2")).toMatch(/ · Original transaction deleted$/);
  });
});

describe("debtDescription with a deleted settlement transaction", () => {
  const request = { id: "sr-1", status: "approved" } as Debt["settlementRequests"][number];

  it("flags either deleted side and never an unflagged settlement", () => {
    const plain = makeDebt({ settlementRequests: [{ ...request, debtorTransactionDeleted: false, creditorTransactionDeleted: false }] });
    expect(debtDescription(plain, "user-2")).not.toMatch(/Linked transaction deleted/);
    expect(hasDeletedLinkedTransaction({})).toBe(false);
    for (const flag of ["debtorTransactionDeleted", "creditorTransactionDeleted"] as const) {
      const debt = makeDebt({ settlementRequests: [{ ...request, [flag]: true }] });
      expect(debtDescription(debt, "user-2")).toMatch(/ · Linked transaction deleted$/);
    }
  });
});

describe("statusLabel", () => {
  it("labels a fully-settled debt as 'settled'", () => {
    expect(statusLabel(makeDebt({ outstandingAmount: "0" }))).toBe("Settled");
  });

  it("labels a debt with a partial pending request", () => {
    expect(
      statusLabel(
        makeDebt({
          outstandingAmount: "60",
          pendingSettlementAmount: "20",
          settlementRequests: [{ id: "r", status: "pending", amount: "20" } as SettlementRequest]
        })
      )
    ).toBe("Settlement pending (partial)");
  });

  it("derives the label from the pending request, not the aggregate pending amount", () => {
    const request = { id: "r1", status: "pending", amount: "20" } as SettlementRequest;
    expect(
      statusLabel(
        makeDebt({ outstandingAmount: "60", pendingSettlementAmount: "60", settlementRequests: [request] })
      )
    ).toBe("Settlement pending (partial)");
    expect(
      statusLabel(
        makeDebt({
          outstandingAmount: "60",
          pendingSettlementAmount: "20",
          settlementRequests: [{ ...request, amount: "60" }]
        })
      )
    ).toBe("Settlement pending (full)");
  });

  it("labels a debt whose pending request covers the outstanding amount", () => {
    expect(
      statusLabel(
        makeDebt({
          outstandingAmount: "60",
          pendingSettlementAmount: "60",
          settlementRequests: [{ id: "r", status: "pending", amount: "60" } as SettlementRequest]
        })
      )
    ).toBe("Settlement pending (full)");
  });

  it("humanizes the raw status otherwise", () => {
    expect(
      statusLabel(makeDebt({ outstandingAmount: "60", pendingSettlementAmount: "0", status: "partial" }))
    ).toBe("Partial");
  });
});

describe("availableSettlementAmount", () => {
  it("subtracts already-pending settlement amount from outstanding", () => {
    expect(
      availableSettlementAmount(
        makeDebt({ outstandingAmount: "60", pendingSettlementAmount: "20" })
      )
    ).toBe("40.00");
  });

  it("subtracts exactly for crypto debts", () => {
    expect(
      availableSettlementAmount(
        makeDebt({
          currency: "BTC",
          outstandingAmount: "1.234567890123456789",
          pendingSettlementAmount: "0.62"
        })
      )
    ).toBe("0.614567890123456789");
  });

  it("never goes below zero", () => {
    expect(
      availableSettlementAmount(
        makeDebt({ outstandingAmount: "10", pendingSettlementAmount: "20" })
      )
    ).toBe("0");
  });
});

describe("isAppliedSettlementRequest", () => {
  it("trusts the server-computed applied flag over the account ids", () => {
    expect(isAppliedSettlementRequest({ status: "approved", applied: false, creditorAccountId: "x" })).toBe(false);
    expect(isAppliedSettlementRequest({ status: "approved", applied: true })).toBe(true);
  });

  it.each([
    ["approved with both accounts", "approved", "d", "c", true],
    ["approved with a creditor account only", "approved", null, "c", true],
    ["approved with no accounts (direct settle)", "approved", null, null, true],
    ["approved with only a debtor account (legacy artifact)", "approved", "d", null, false],
    ["pending", "pending", null, null, false],
    ["rejected", "rejected", "d", "c", false]
  ])("%s", (_label, status, debtorAccountId, creditorAccountId, expected) => {
    expect(isAppliedSettlementRequest({ status, debtorAccountId, creditorAccountId })).toBe(expected);
  });
});

describe("pending request helpers", () => {
  const pending = { id: "r1", status: "pending", amount: "20" } as SettlementRequest;

  it("pendingRequestFor finds only a pending request", () => {
    expect(pendingRequestFor(makeDebt({ settlementRequests: [pending] }))).toBe(pending);
    expect(
      pendingRequestFor(makeDebt({ settlementRequests: [{ ...pending, status: "approved" }] }))
    ).toBeUndefined();
  });

  it("isRequestable is false with a pending request or nothing available", () => {
    expect(isRequestable(makeDebt())).toBe(true);
    expect(isRequestable(makeDebt({ settlementRequests: [pending], pendingSettlementAmount: "20" }))).toBe(false);
    expect(isRequestable(makeDebt({ outstandingAmount: "60", pendingSettlementAmount: "60" }))).toBe(false);
  });

  it("requestCoverage reports partial remainder and full coverage", () => {
    const debt = makeDebt({ outstandingAmount: "60" });
    expect(requestCoverage(debt, pending)).toEqual({ full: false, remaining: "40.00" });
    expect(requestCoverage(debt, { ...pending, amount: "60" })).toEqual({ full: true, remaining: "0" });
  });
});

describe("canSettleDirectly", () => {
  it("is true only for the creditor while something is outstanding", () => {
    expect(canSettleDirectly(makeDebt(), "user-1")).toBe(true);
    expect(canSettleDirectly(makeDebt(), "user-2")).toBe(false);
    expect(canSettleDirectly(makeDebt(), undefined)).toBe(false);
    expect(canSettleDirectly(makeDebt({ outstandingAmount: "0" }), "user-1")).toBe(false);
  });
});

describe("invitationSummary", () => {
  const names = { owner: "Ana", participant: "Bo" };
  it.each([
    ["expense", "participant", "Ana asks you to cover $5"],
    ["expense", "owner", "Bo owes you $5"],
    ["income", "participant", "Ana will owe you $5"],
    ["income", "owner", "You owe Bo $5"],
    [null, "participant", "Ana shares $5 with you"],
    [null, "owner", "Bo's share: $5"]
  ] as const)("%s / %s viewer", (type, viewer, expected) => {
    expect(invitationSummary(type, viewer, names, "$5")).toBe(expected);
  });
});
