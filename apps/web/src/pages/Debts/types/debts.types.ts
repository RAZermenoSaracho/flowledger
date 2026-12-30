/** In-progress settlement request form state. */
export type SettlementDraft = {
  amount: string;
  /** Amount in the account's currency; empty unless the account's currency differs from the debt's. */
  accountAmount: string;
  accountId: string;
  categoryId: string;
  note: string;
  paymentInfo: string;
};

/** In-progress settlement approval form state. */
export type SettlementApprovalDraft = {
  /** Amount in the deposit account's currency; empty unless it differs from the debt's currency. */
  accountAmount: string;
  accountId: string;
  categoryId: string;
};

/** Which tab of the debts page is active. */
export type DebtsTab = "balances" | "settlementRequests" | "reversalRequests" | "settled" | "sharedExpenses" | "awaiting";

/** Outcome of a reversal decision, shown by the page-level feedback banner until dismissed. */
export type ReversalFeedback = {
  kind: "success" | "error";
  message: string;
  /** Where the user can see the resulting record. */
  link?: { to: string; label: string };
};

/** Outcome of a sequential direct-settlement run: ids that settled and, per failed debt, its title and the API message. */
export type BulkSettleResult = {
  settledIds: string[];
  /** The money owed back was kept, so there is no payment to record. */
  kept?: boolean;
  failures: { debtId: string; title: string; message: string }[];
};
