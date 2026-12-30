import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { acceptedCeiling, appendCorrection, assertConfirmed, consequenceOf, isCancelled, mustKeep } from "../corrections.js";

const D = (value: number) => new Prisma.Decimal(value);
const row = (overrides: Record<string, unknown> = {}) =>
  ({
    id: "p1",
    userId: "u2",
    participantName: "@bea",
    currency: "MXN",
    acceptance: "accepted",
    shareAmount: D(100),
    paidAmount: D(0),
    settlementRequests: [],
    ...overrides
  }) as never;

describe("corrections", () => {
  it("keeps a row with anything to remember and drops an untouched one", () => {
    expect(mustKeep(row())).toBe(true);
    expect(mustKeep(row({ userId: null }))).toBe(false);
    expect(mustKeep(row({ acceptance: "proposed" }))).toBe(false);
    expect(mustKeep(row({ acceptance: "proposed", paidAmount: D(1) }))).toBe(true);
    expect(isCancelled(row({ shareAmount: D(0) }))).toBe(true);
  });

  it("remembers the highest accepted amount across corrections", () => {
    const lowered = row({ shareAmount: D(40), corrections: appendCorrection(row(), D(40)) });
    expect(acceptedCeiling(lowered).toNumber()).toBe(100);
    expect(acceptedCeiling(row({ acceptance: "proposed" })).toNumber()).toBe(0);
  });

  it("asks only about reductions and removals someone else can see", () => {
    expect(consequenceOf(row(), D(120))).toBeNull();
    expect(consequenceOf(row({ userId: null }), D(10))).toBeNull();
    expect(consequenceOf(row(), D(10))).toMatchObject({ from: "100", to: "10" });
    expect(consequenceOf(row({ acceptance: "proposed" }), null)).toMatchObject({ to: null });
  });

  it("accepts only the hash of exactly the current consequences", () => {
    const list = [consequenceOf(row(), D(10))!];
    let confirm = "";
    try {
      assertConfirmed(list, undefined);
    } catch (error) {
      confirm = (error as { details: { confirm: string } }).details.confirm;
    }
    expect(confirm).toHaveLength(64);
    expect(() => assertConfirmed(list, confirm)).not.toThrow();
    expect(() => assertConfirmed([{ ...list[0]!, paid: "5" }], confirm)).toThrow();
    expect(() => assertConfirmed([], undefined)).not.toThrow();
  });
});
