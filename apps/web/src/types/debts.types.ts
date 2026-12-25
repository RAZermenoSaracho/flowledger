import type { RateNotes, RateStatus } from "@flowledger/shared";
import type { SettlementStatus } from "@flowledger/shared";
import type { SharedExpense, SharedExpenseParticipant } from "./sharedExpenses.types";
import type { PublicUser } from "./users.types";


/** Settlement request record shape. */
export type SettlementRequest = {
  id: string;
  sharedExpenseParticipantId: string;
  debtorUserId: string;
  creditorUserId: string;
  amount: string;
  status: SettlementStatus;
  reversals?: ProjectedReversal[];
  note?: string | null;
  paymentInfo?: string | null;
  debtorAccountId?: string | null;
  debtorCategoryId?: string | null;
  creditorAccountId?: string | null;
  creditorCategoryId?: string | null;
  debtorTransactionId?: string | null;
  creditorTransactionId?: string | null;
  /** True when this side's linked transaction was deleted after the settlement was recorded; false for direct settlements. */
  debtorTransactionDeleted?: boolean;
  creditorTransactionDeleted?: boolean;
  /** Server-computed: an approved request that actually changed the debt's paid amount. Present because the counterparty's account id is not sent. */
  applied?: boolean;
  /** Server-computed: approved with neither account, i.e. a direct settle that created no transactions. */
  direct?: boolean;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string | null;
  debtor?: PublicUser;
  creditor?: PublicUser;
  sharedExpenseParticipant?: Debt;
};

/** A shared-expense participant's debt, with server-computed outstanding/pending amounts. */
export type Debt = SharedExpenseParticipant & {
  sharedExpenseId: string;
  debtorUserId?: string | null;
  creditorUserId?: string | null;
  /** Exact decimal string in the debt's `currency`. */
  outstandingAmount: string;
  outstandingAmountInPreferredCurrency?: number | null;
  rateStatus?: RateStatus;
  rateAsOf?: string;
  /** Exact decimal string in the debt's `currency`. */
  pendingSettlementAmount: string;
  sharedExpense: SharedExpense & {
    owner?: PublicUser;
  };
  user?: PublicUser | null;
  settlementRequests: SettlementRequest[];
};

/** Aggregated per-person balance across all shared debts with that person. */
export type PersonBalance = {
  key: string;
  person: PublicUser | null;
  fallbackName: string;
  theyOweMe: Debt[];
  iOweThem: Debt[];
  theyOweMeTotal: number;
  iOweThemTotal: number;
  netBalance: number;
  partial?: boolean;
  excluded?: string[];
  disclosures?: RateNotes["disclosures"];
  pricesAsOf?: string;
};

/** Server-computed debts/balances/settlement-request payload returned by `listDebts`. */
export type DebtsResponse = {
  iOwe: Debt[];
  owedToMe: Debt[];
  /** Proposed shares, listed to the owner and the participant; not counted in balances. */
  awaitingAcceptance?: Debt[];
  /** Rejected shares, owner only. */
  rejectedShares?: Debt[];
  balances: PersonBalance[];
  pendingSettlementRequests: SettlementRequest[];
  approvedSettlementRequests: SettlementRequest[];
  settledDebts: Debt[];
  /** Outstanding debts that have at least one reversed settlement; they cannot appear in `settledDebts`. */
  reversedSettlementDebts?: Debt[];
  reversalRequests: ProjectedReversal[];
};

/** One reason approving a request would fail right now; `requester` blockers are about the debtor's setup and carry no ids. */
export type ApprovalBlocker = { side: "you" | "requester"; message: string };

/** What `GET /settlements/:id/approval-preview` returns: the creditor's own income transaction in full, the debtor's expense by amount only. */
export type ApprovalPreview = {
  settlementRequestId: string;
  amount: string;
  currency: string;
  own: {
    name: string;
    amount: string;
    currency: string;
    account: { id: string; name: string; currency: string };
    accountAmount: string | null;
    category: { id: string; name: string } | null;
    expenseOffsetCategory: { id: string; name: string } | null;
  } | null;
  counterparty: { role: "debtor"; user: PublicUser; amount: string; currency: string };
  debt: { outstandingBefore: string; outstandingAfter: string; statusAfter: string };
  blockers: ApprovalBlocker[];
};

/** One entry of a batch approval: approved, or failed with the server's message. */
export type BatchApprovalResult =
  | { status: "approved"; settlementRequestId: string }
  | { status: "failed"; settlementRequestId: string; statusCode: number; error: string };

/** A reversal attempt projected with only the viewer's transaction consent and outcome. */
export type ProjectedReversal = {
  id: string;
  settlementRequestId: string | null;
  status: "requested" | "approved" | "rejected" | "cancelled" | "voided";
  requestedByUserId: string;
  counterpartyUserId: string;
  requestedBy: PublicUser;
  counterparty: PublicUser;
  requesterIsDebtor: boolean;
  amount: string;
  currency: string;
  sharedExpenseId: string;
  sharedExpenseTitle: string;
  createdAt: string;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  myRole: "debtor" | "creditor";
  iRequested: boolean;
  ownRemovesTransaction: boolean;
  /** The requester's own-transaction consent, present only for the approving party of an open attempt. */
  requesterRemovesTransaction?: boolean | null;
  ownOutcome: "removed" | "kept" | "already_deleted" | "not_applicable" | null;
  ownKeepReason:
    | "not_consented"
    | "link_mismatch"
    | "corrected"
    | "category_changed"
    | "shared_expense_attached"
    | "modified_after_consent"
    | "relation_missing"
    | null;
  ownRemovedTransactionId: string | null;
};

/** Explicit consent tied to the transaction version shown to the approving user. */
export type ReversalConsent = {
  removeMyTransaction: boolean;
  ownTransactionUpdatedAt?: string;
};
