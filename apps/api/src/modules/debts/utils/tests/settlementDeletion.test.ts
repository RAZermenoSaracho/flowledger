import { describe, expect, it } from "vitest";
import { withDebtSettlementDeletionFlags, withSettlementDeletionFlags } from "../settlementDeletion.js";

const at = new Date("2026-01-01T00:00:00Z");
const request = (overrides = {}) => ({
  debtorTransactionId: "d" as string | null,
  creditorTransactionId: "c" as string | null,
  linkedTransactionDeletedAt: null as Date | null,
  ...overrides
});

describe("withSettlementDeletionFlags", () => {
  it("flags nothing for a request with linked transactions", () => {
    expect(withSettlementDeletionFlags(request())).toMatchObject({ debtorTransactionDeleted: false, creditorTransactionDeleted: false });
  });

  it("never flags null ids without the marker (direct settlement)", () => {
    const direct = request({ debtorTransactionId: null, creditorTransactionId: null });
    expect(withSettlementDeletionFlags(direct)).toMatchObject({ debtorTransactionDeleted: false, creditorTransactionDeleted: false });
  });

  it("flags only the side whose id is null once the marker is set", () => {
    expect(withSettlementDeletionFlags(request({ debtorTransactionId: null, linkedTransactionDeletedAt: at }))).toMatchObject({
      debtorTransactionDeleted: true,
      creditorTransactionDeleted: false
    });
    expect(withSettlementDeletionFlags(request({ creditorTransactionId: null, linkedTransactionDeletedAt: at }))).toMatchObject({
      debtorTransactionDeleted: false,
      creditorTransactionDeleted: true
    });
  });

  it("flags both sides when both are deleted", () => {
    const both = request({ debtorTransactionId: null, creditorTransactionId: null, linkedTransactionDeletedAt: at });
    expect(withSettlementDeletionFlags(both)).toMatchObject({ debtorTransactionDeleted: true, creditorTransactionDeleted: true });
  });
});

describe("withDebtSettlementDeletionFlags", () => {
  it("flags every nested request and keeps the other fields", () => {
    const debt = withDebtSettlementDeletionFlags({
      id: "debt",
      settlementRequests: [request(), request({ debtorTransactionId: null, linkedTransactionDeletedAt: at })]
    });
    expect(debt.id).toBe("debt");
    expect(debt.settlementRequests.map((r) => r.debtorTransactionDeleted)).toEqual([false, true]);
  });
});
