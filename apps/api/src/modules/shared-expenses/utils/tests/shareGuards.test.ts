import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  assertNotSettled,
  assertShareEditable,
  assertTypeChangeAllowed,
  isSettledAllocation,
  pendingRequestAmount
} from "../shareGuards.js";

const D = (value: number | string) => new Prisma.Decimal(value);
const participant = (overrides: Record<string, unknown> = {}) =>
  ({ id: "p1", participantName: "@friend", shareAmount: D(40), paidAmount: D(0), currency: "USD", acceptance: "accepted", settlementRequests: [], ...overrides }) as never;

describe("pendingRequestAmount", () => {
  it("sums only pending requests", () => {
    expect(
      pendingRequestAmount({
        settlementRequests: [
          { id: "a", status: "pending", amount: D(5) },
          { id: "b", status: "pending", amount: D("2.5") },
          { id: "c", status: "rejected", amount: D(100) }
        ]
      })
    ).toEqual(new Prisma.Decimal("7.5"));
  });
});

describe("isSettledAllocation", () => {
  it("needs acceptance and a fully paid share", () => {
    expect(isSettledAllocation(participant({ paidAmount: D(40) }))).toBe(true);
    expect(isSettledAllocation(participant({ paidAmount: D("39.99") }))).toBe(false);
    expect(isSettledAllocation(participant({ paidAmount: D(40), acceptance: "proposed" }))).toBe(false);
    expect(isSettledAllocation(participant({ paidAmount: D(40), acceptance: "rejected" }))).toBe(false);
  });

  it("assertNotSettled throws only for a settled allocation", () => {
    expect(() => assertNotSettled(participant({ paidAmount: D(40) }), "f")).toThrow("add an additional allocation");
    expect(() => assertNotSettled(participant({ paidAmount: D(10) }), "f")).not.toThrow();
  });
});

describe("assertTypeChangeAllowed", () => {
  it("allows an unchanged type and a change with no activity", () => {
    expect(() => assertTypeChangeAllowed([participant({ paidAmount: D(5) })], "expense", "expense")).not.toThrow();
    expect(() => assertTypeChangeAllowed([participant()], "expense", "income")).not.toThrow();
  });

  it("blocks a change on `type` while paid or a settlement is pending or approved", () => {
    expect(() => assertTypeChangeAllowed([participant({ paidAmount: D(5) })], "expense", "income")).toThrow(
      expect.objectContaining({ details: { issues: { formErrors: [], fieldErrors: { type: expect.any(Array) } } } })
    );
    for (const status of ["pending", "approved"]) {
      // A return brings `paidAmount` back to 0 while both settlements still stand.
      expect(() =>
        assertTypeChangeAllowed([participant({ settlementRequests: [{ id: "r", status, amount: D(1) }] })], "expense", "transfer")
      ).toThrow("Reverse or withdraw");
    }
    expect(() =>
      assertTypeChangeAllowed([participant({ settlementRequests: [{ id: "r", status: "reversed", amount: D(1) }] })], "expense", "income")
    ).not.toThrow();
  });
});

describe("assertShareEditable", () => {
  const edit = (row: never, next: number, type = "expense") => () => assertShareEditable(row, D(next), "f", type);

  it("lets an expense share be lowered below what was paid, even when settled", () => {
    expect(edit(participant({ paidAmount: D(40) }), 0)).not.toThrow();
  });

  it("keeps an income share at or above paid plus pending", () => {
    const p = participant({ paidAmount: D(10), settlementRequests: [{ id: "r", status: "pending", amount: D(10) }] });
    expect(edit(p, 19, "income")).toThrow("cannot be below");
    expect(edit(p, 20, "income")).not.toThrow();
  });

  it("does not raise a paid share above what was accepted, but restores a lowered one up to it", () => {
    expect(edit(participant({ paidAmount: D(10) }), 50)).toThrow("additional allocation");
    const lowered = participant({
      shareAmount: D(10),
      paidAmount: D(10),
      corrections: [{ at: "2026-01-01T00:00:00Z", from: "40", to: "10", currency: "USD", ceiling: "40" }]
    });
    expect(edit(lowered, 40)).not.toThrow();
    expect(edit(lowered, 41)).toThrow("additional allocation");
    expect(edit(participant(), 50)).not.toThrow();
  });
});

describe("crypto exactness", () => {
  it("treats 0.4 + 0.6 ETH paid as settling a 1 ETH share", () => {
    const paid = D("0.4").plus("0.6");
    expect(isSettledAllocation(participant({ shareAmount: D("1"), paidAmount: paid }))).toBe(true);
    expect(isSettledAllocation(participant({ shareAmount: D("1"), paidAmount: D("0.999999999999999999") }))).toBe(false);
  });

  it("sums 0.01 BTC pending requests without float drift", () => {
    const requests = Array.from({ length: 10 }, () => ({ id: "r", status: "pending", amount: D("0.01") }));
    expect(pendingRequestAmount({ settlementRequests: requests }).toFixed()).toBe("0.1");
  });
});
