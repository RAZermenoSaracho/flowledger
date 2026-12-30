import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  debtPosition,
  getDebtDirection,
  isDebtRelevantToUser,
  isSettlementDirectionCurrent,
  settlementSign
} from "../debtDirection.js";

const unpaid = { shareAmount: new Prisma.Decimal(40), paidAmount: new Prisma.Decimal(0) };

const expenseDebt = {
  userId: "participant-1",
  sharedExpense: {
    ownerUserId: "owner-1",
    transaction: { type: "expense" as const }
  }
};

const incomeDebt = {
  userId: "participant-1",
  sharedExpense: {
    ownerUserId: "owner-1",
    transaction: { type: "income" as const }
  }
};

const transferDebt = {
  userId: "participant-1",
  sharedExpense: {
    ownerUserId: "owner-1",
    transaction: { type: "transfer" as const }
  }
};

const manualExpenseDebt = {
  userId: null,
  sharedExpense: {
    ownerUserId: "owner-1",
    transaction: { type: "expense" as const }
  }
};

const manualIncomeDebt = {
  userId: null,
  sharedExpense: {
    ownerUserId: "owner-1",
    transaction: { type: "income" as const }
  }
};

describe("getDebtDirection", () => {
  it("puts the participant as debtor and owner as creditor for an expense", () => {
    expect(getDebtDirection(expenseDebt)).toEqual({
      debtorUserId: "participant-1",
      creditorUserId: "owner-1"
    });
  });

  it("puts the owner as debtor and participant as creditor for income", () => {
    expect(getDebtDirection(incomeDebt)).toEqual({
      debtorUserId: "owner-1",
      creditorUserId: "participant-1"
    });
  });

  it("returns null for a transfer (transfers have no debt direction)", () => {
    expect(getDebtDirection(transferDebt)).toBeNull();
  });

  it("keeps a null debtorUserId for a manual (unlinked) participant on an expense", () => {
    expect(getDebtDirection(manualExpenseDebt)).toEqual({
      debtorUserId: null,
      creditorUserId: "owner-1"
    });
  });

  it("keeps a null creditorUserId for a manual (unlinked) participant on income", () => {
    expect(getDebtDirection(manualIncomeDebt)).toEqual({
      debtorUserId: "owner-1",
      creditorUserId: null
    });
  });
});

describe("isDebtRelevantToUser", () => {
  it("is true for the debtor", () => {
    expect(isDebtRelevantToUser(expenseDebt, "participant-1")).toBe(true);
  });

  it("is true for the creditor", () => {
    expect(isDebtRelevantToUser(expenseDebt, "owner-1")).toBe(true);
  });

  it("is false for an unrelated user", () => {
    expect(isDebtRelevantToUser(expenseDebt, "unrelated-1")).toBe(false);
  });

  it("is true for the owner even with a manual (null userId) participant", () => {
    expect(isDebtRelevantToUser(manualExpenseDebt, "owner-1")).toBe(true);
  });

  it("is false for a transfer (no direction at all)", () => {
    expect(isDebtRelevantToUser(transferDebt, "participant-1")).toBe(false);
  });
});

describe("isSettlementDirectionCurrent", () => {
  it("is true when the settlement's debtor/creditor match the current direction", () => {
    expect(
      isSettlementDirectionCurrent({ ...incomeDebt, ...unpaid }, {
        debtorUserId: "owner-1",
        creditorUserId: "participant-1"
      })
    ).toBe(true);
  });

  it("is false when the settlement's direction is reversed from current", () => {
    expect(
      isSettlementDirectionCurrent({ ...incomeDebt, ...unpaid }, {
        debtorUserId: "participant-1",
        creditorUserId: "owner-1"
      })
    ).toBe(false);
  });

  it("is false when the debt has no direction (transfer)", () => {
    expect(
      isSettlementDirectionCurrent({ ...transferDebt, ...unpaid }, {
        debtorUserId: "owner-1",
        creditorUserId: "participant-1"
      })
    ).toBe(false);
  });
});

describe("a debt paid beyond its share", () => {
  const overpaid = { ...expenseDebt, shareAmount: new Prisma.Decimal(10), paidAmount: new Prisma.Decimal(40) };
  const payment = { debtorUserId: "participant-1", creditorUserId: "owner-1" };
  const back = { debtorUserId: "owner-1", creditorUserId: "participant-1" };

  it("swaps who owes whom", () => {
    expect(debtPosition(overpaid)).toEqual(back);
    expect(debtPosition({ ...expenseDebt, ...unpaid })).toEqual(payment);
  });

  it("signs a return -1 and a payment 1", () => {
    expect(settlementSign(overpaid, back)).toBe(-1);
    expect(settlementSign(overpaid, payment)).toBe(1);
  });

  it("accepts a return only while money is owed back", () => {
    expect(isSettlementDirectionCurrent(overpaid, back)).toBe(true);
    expect(isSettlementDirectionCurrent({ ...expenseDebt, ...unpaid }, back)).toBe(false);
  });
});

describe("getDebtDirection on a detached shared expense", () => {
  it("derives the direction from the origin snapshot", () => {
    const detached = (originType: "expense" | "income") => ({
      userId: "participant-1",
      sharedExpense: { ownerUserId: "owner-1", transaction: null, originType }
    });

    expect(getDebtDirection(detached("expense"))).toEqual({ debtorUserId: "participant-1", creditorUserId: "owner-1" });
    expect(getDebtDirection(detached("income"))).toEqual({ debtorUserId: "owner-1", creditorUserId: "participant-1" });
  });

  it("has no direction when the snapshot is missing", () => {
    expect(getDebtDirection({ userId: "p", sharedExpense: { ownerUserId: "o", transaction: null } })).toBeNull();
  });
});
