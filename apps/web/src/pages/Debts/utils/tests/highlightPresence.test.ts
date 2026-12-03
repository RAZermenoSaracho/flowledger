import { describe, expect, it } from "vitest";
import type { Debt, DebtsResponse, SettlementRequest } from "../../../../types/debts.types";
import { isHighlightAbsent } from "../highlightPresence";

const none = { debtId: null, settlementId: null, reversalId: null };

function debts(overrides: Partial<DebtsResponse> = {}): DebtsResponse {
  return {
    iOwe: [],
    owedToMe: [],
    balances: [],
    pendingSettlementRequests: [],
    approvedSettlementRequests: [],
    settledDebts: [],
    reversalRequests: [],
    ...overrides
  };
}

const debt = (id: string, settlementRequests: SettlementRequest[] = []) => ({ id, settlementRequests }) as unknown as Debt;

describe("isHighlightAbsent", () => {
  it("is false before data loads or when nothing is requested", () => {
    expect(isHighlightAbsent(undefined, { ...none, debtId: "d1" })).toBe(false);
    expect(isHighlightAbsent(debts(), none)).toBe(false);
  });

  it("finds a debt in any list", () => {
    expect(isHighlightAbsent(debts({ settledDebts: [debt("d1")] }), { ...none, debtId: "d1" })).toBe(false);
    expect(isHighlightAbsent(debts({ awaitingAcceptance: [debt("d1")] }), { ...none, debtId: "d1" })).toBe(false);
    expect(isHighlightAbsent(debts({ owedToMe: [debt("d2")] }), { ...none, debtId: "d1" })).toBe(true);
  });

  it("finds a settlement on a debt or in the pending list", () => {
    const request = { id: "s1" } as SettlementRequest;
    expect(isHighlightAbsent(debts({ owedToMe: [debt("d1", [request])] }), { ...none, settlementId: "s1" })).toBe(false);
    expect(isHighlightAbsent(debts({ pendingSettlementRequests: [request] }), { ...none, settlementId: "s1" })).toBe(false);
    expect(isHighlightAbsent(debts(), { ...none, settlementId: "s1" })).toBe(true);
  });

  it("resolves a share invitation against every debt list, not what a tab filter shows", () => {
    const invitation = { ...debt("d1"), sharedExpenseId: "se1" } as Debt;
    expect(isHighlightAbsent(debts({ awaitingAcceptance: [invitation] }), { ...none, sharedExpenseId: "se1" })).toBe(false);
    expect(isHighlightAbsent(debts({ rejectedShares: [invitation] }), { ...none, sharedExpenseId: "se1" })).toBe(false);
    expect(isHighlightAbsent(debts({ awaitingAcceptance: [invitation] }), { ...none, sharedExpenseId: "gone" })).toBe(true);
  });

  it("checks reversals by id", () => {
    const reversalRequests = [{ id: "r1" }] as DebtsResponse["reversalRequests"];
    expect(isHighlightAbsent(debts({ reversalRequests }), { ...none, reversalId: "r1" })).toBe(false);
    expect(isHighlightAbsent(debts(), { ...none, reversalId: "r1" })).toBe(true);
  });
});
