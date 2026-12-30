import type {
  Debt,
  ProjectedReversal,
  SettlementRequest
} from "../../../../types/debts.types";

/** A viewer-projected open reversal for component interactions. */
export function reversal(
  overrides: Partial<ProjectedReversal> = {}
): ProjectedReversal {
  return {
    id: "rev-1",
    settlementRequestId: "sr-1",
    status: "requested",
    requestedByUserId: "debtor",
    counterpartyUserId: "creditor",
    requestedBy: {
      id: "debtor",
      username: "ana",
      displayName: "Ana",
      nickname: null
    },
    counterparty: {
      id: "creditor",
      username: "sam",
      displayName: "Sam",
      nickname: null
    },
    requesterIsDebtor: true,
    amount: "40",
    currency: "USD",
    sharedExpenseId: "expense",
    sharedExpenseTitle: "Dinner",
    createdAt: "2026-01-01T12:00:00Z",
    resolvedAt: null,
    resolvedByUserId: null,
    myRole: "creditor",
    iRequested: false,
    ownRemovesTransaction: false,
    ownOutcome: null,
    ownKeepReason: null,
    ownRemovedTransactionId: null,
    ...overrides
  };
}

/** A settlement exposing only the creditor's transaction id. */
export function settlement(
  overrides: Partial<SettlementRequest> = {}
): SettlementRequest {
  return {
    id: "sr-1",
    sharedExpenseParticipantId: "debt",
    debtorUserId: "debtor",
    creditorUserId: "creditor",
    amount: "40",
    status: "approved",
    applied: true,
    creditorTransactionId: "tx-own",
    createdAt: "2026-01-01T12:00:00Z",
    updatedAt: "2026-01-01T12:00:00Z",
    ...overrides
  };
}

/** Minimal debt containing the supplied history rows. */
export function debt(requests: SettlementRequest[]): Debt {
  return {
    id: "debt",
    currency: "USD",
    shareAmount: "40",
    paidAmount: "40",
    creditorUserId: "creditor",
    debtorUserId: "debtor",
    sharedExpense: { ownerUserId: "creditor", transaction: { type: "expense" } },
    settlementRequests: requests
  } as unknown as Debt;
}

/** Transaction returned by the own-side detail endpoint. */
export const ownTransaction = {
  id: "tx-own",
  name: "Dinner payment",
  amount: "40",
  executionCurrency: "USD",
  date: "2026-01-01",
  updatedAt: "2026-01-02T12:00:00.000Z"
};
