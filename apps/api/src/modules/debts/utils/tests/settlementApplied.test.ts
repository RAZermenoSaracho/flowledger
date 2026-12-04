import { describe, expect, it } from "vitest";
import { appliedSettlementWhere, isAppliedSettlement } from "../settlementApplied.js";

describe("isAppliedSettlement", () => {
  it.each([
    ["approved with both accounts (applied approval)", "approved", "d", "c", true],
    ["approved with creditor account only", "approved", null, "c", true],
    ["approved with no accounts (direct settle)", "approved", null, null, true],
    ["approved with debtor account only (legacy flip artifact)", "approved", "d", null, false],
    ["pending", "pending", null, null, false],
    ["pending with accounts", "pending", "d", "c", false],
    ["rejected", "rejected", null, null, false]
  ])("%s", (_label, status, debtorAccountId, creditorAccountId, expected) => {
    expect(isAppliedSettlement({ status, debtorAccountId, creditorAccountId })).toBe(expected);
  });

  it("exposes the matching Prisma fragment", () => {
    expect(appliedSettlementWhere).toEqual({
      status: "approved",
      OR: [{ creditorAccountId: { not: null } }, { debtorAccountId: null, creditorAccountId: null }]
    });
  });
});
