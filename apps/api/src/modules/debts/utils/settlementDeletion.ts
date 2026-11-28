type LinkedSettlementFields = {
  debtorTransactionId: string | null;
  creditorTransactionId: string | null;
  linkedTransactionDeletedAt: Date | null;
};

/**
 * Adds `debtorTransactionDeleted` / `creditorTransactionDeleted` to a settlement request: true only when
 * `linkedTransactionDeletedAt` is set and that side's transaction id is now null. A null id alone is never
 * enough, because direct settlements start with null ids and must show no indicator.
 */
export function withSettlementDeletionFlags<T extends LinkedSettlementFields>(request: T) {
  const deleted = Boolean(request.linkedTransactionDeletedAt);
  return {
    ...request,
    debtorTransactionDeleted: deleted && request.debtorTransactionId === null,
    creditorTransactionDeleted: deleted && request.creditorTransactionId === null
  };
}

type DeletionFlags = { debtorTransactionDeleted: boolean; creditorTransactionDeleted: boolean };

/** Applies {@link withSettlementDeletionFlags} to every settlement request nested under a debt. */
export function withDebtSettlementDeletionFlags<
  TDebt extends { settlementRequests: LinkedSettlementFields[] }
>(debt: TDebt): Omit<TDebt, "settlementRequests"> & {
  settlementRequests: (TDebt["settlementRequests"][number] & DeletionFlags)[];
} {
  return { ...debt, settlementRequests: debt.settlementRequests.map(withSettlementDeletionFlags) };
}
