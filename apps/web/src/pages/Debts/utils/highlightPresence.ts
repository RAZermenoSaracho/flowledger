import type { DebtsResponse } from "../../../types/debts.types";

/** Record ids a notification deep link asked the Debts pages to highlight. */
export type RequestedHighlights = {
  debtId: string | null;
  settlementId: string | null;
  reversalId: string | null;
};

/**
 * Whether a requested debt, settlement or reversal id is absent from the full (unfiltered, all-tab) debts payload, i.e. the
 * record was deleted or is not accessible. Based on data rather than the DOM, so a record hidden by a search filter or an
 * unmounted tab never counts as absent. Returns false when nothing was requested or the data has not loaded.
 */
export function isHighlightAbsent(debts: DebtsResponse | undefined, requested: RequestedHighlights): boolean {
  if (!debts) return false;
  const allDebts = [
    ...debts.iOwe,
    ...debts.owedToMe,
    ...(debts.awaitingAcceptance ?? []),
    ...(debts.rejectedShares ?? []),
    ...debts.settledDebts,
    ...(debts.reversedSettlementDebts ?? []),
    ...debts.balances.flatMap((balance) => [...balance.theyOweMe, ...balance.iOweThem])
  ];
  if (requested.reversalId) return !debts.reversalRequests.some((reversal) => reversal.id === requested.reversalId);
  if (requested.settlementId) {
    return ![
      ...debts.pendingSettlementRequests,
      ...debts.approvedSettlementRequests,
      ...allDebts.flatMap((debt) => debt.settlementRequests ?? [])
    ].some((request) => request.id === requested.settlementId);
  }
  if (requested.debtId) return !allDebts.some((debt) => debt.id === requested.debtId);
  return false;
}
