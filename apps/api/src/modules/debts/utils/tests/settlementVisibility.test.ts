import { describe, expect, it } from "vitest";
import { visibleToWhere, withoutHiddenSettlements } from "../settlementVisibility.js";

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  debtorUserId: "debtor",
  creditorUserId: "creditor",
  sharedExpenseParticipantId: "p1",
  hiddenByDebtorAt: null,
  hiddenByCreditorAt: null,
  ...extra
});

describe("withoutHiddenSettlements", () => {
  it("drops only the rows the viewer hid, in nested arrays too", () => {
    const hiddenByCreditor = row("a", { hiddenByCreditorAt: new Date() });
    const value = { debt: { settlementRequests: [hiddenByCreditor, row("b")] }, list: [row("c", { hiddenByDebtorAt: new Date() })] };

    const asCreditor = withoutHiddenSettlements(value, "creditor");
    expect(asCreditor.debt.settlementRequests.map((r) => r.id)).toEqual(["b"]);
    expect(asCreditor.list.map((r) => r.id)).toEqual(["c"]);

    const asDebtor = withoutHiddenSettlements(value, "debtor");
    expect(asDebtor.debt.settlementRequests.map((r) => r.id)).toEqual(["a", "b"]);
    expect(asDebtor.list).toEqual([]);
  });

  it("removes both hidden fields from every row so hiding is unobservable", () => {
    const result = withoutHiddenSettlements({ rows: [row("a", { hiddenByDebtorAt: new Date() })] }, "creditor");
    expect(result.rows[0]).not.toHaveProperty("hiddenByDebtorAt");
    expect(result.rows[0]).not.toHaveProperty("hiddenByCreditorAt");
  });

  it("passes non-plain values and a stranger's view through without dropping rows", () => {
    const date = new Date();
    expect(withoutHiddenSettlements(date, "x")).toBe(date);
    expect(withoutHiddenSettlements([row("a", { hiddenByCreditorAt: date })], "stranger")).toHaveLength(1);
  });
});

describe("visibleToWhere", () => {
  it("excludes the viewer's own hidden column on either side", () => {
    expect(visibleToWhere("u1")).toEqual({
      NOT: {
        OR: [
          { debtorUserId: "u1", hiddenByDebtorAt: { not: null } },
          { creditorUserId: "u1", hiddenByCreditorAt: { not: null } }
        ]
      }
    });
  });
});
