import type { WritableTransactionType } from "@flowledger/shared";
import type { Account } from "../../../types/accounts.types";
import type { useImportedTransactionsWorkflow } from "../hooks/useImportedTransactionsWorkflow";
import type { Category } from "../../../types/categories.types";
import type { CreditCardKind, ParticipantStatus } from "@flowledger/shared";
import type { ShareAcceptance } from "../../../types/sharedExpenses.types";
import type { ProviderImportedTransaction } from "../../../types/transactions.types";

/** Which of the Transactions page's two tabs is active. */
export type TransactionsTab = "transactions" | "imported";

/**
 * One participant row of a transaction draft's split. `draftId` is the stable client key (an
 * existing participant's server id, or a generated id for a new row); `shareAmount` is the raw input string.
 * `id`, `paidAmount`, `status` and `acceptance` are the server-owned values of a stored row; they are
 * display and lock inputs only and are never sent (the server owns payment and consent state).
 */
export type ParticipantDraft = {
  draftId: string;
  id?: string;
  paidAmount?: string;
  /** The owner corrected a manual participant's paid amount; only then is it sent. */
  paidEdited?: boolean;
  status?: ParticipantStatus;
  acceptance?: ShareAcceptance;
  userId?: string | null;
  participantName: string;
  source: "app" | "manual";
  shareAmount: string;
};

/**
 * Draft state of the Transaction Form View, for new and existing transactions alike. Money and
 * date fields are raw input strings (`date` is a `datetime-local` value); empty strings mean "none".
 * `accountAmount` / `destinationAmount` hold the applied amounts only while their currency coupling shows them, and `feeAmount` / `feeCurrency` the optional fee; all are empty strings otherwise.
 * `isShared`, `sharedTitle` and `participants` are the sharing state, saved with the same request as the other fields.
 */
export type TransactionDraft = {
  name: string;
  amount: string;
  accountAmount: string;
  /** Value in the preferred currency: the stored one (empty without a price) until the user types another. */
  amountInPreferredCurrency: string;
  destinationAmount: string;
  feeAmount: string;
  feeCurrency: string;
  executionCurrency: string;
  type: WritableTransactionType;
  date: string;
  accountId: string;
  transferToAccountId: string;
  categoryId: string;
  /** Category a card refund offsets (`expenseOffsetCategoryId`); only meaningful when `creditCardKind` is `refund`. */
  expenseOffsetCategoryId: string;
  /** Card entry classification; empty means other credit (income) or charge (expense). */
  creditCardKind: CreditCardKind | "";
  groupId: string;
  notes: string;
  /** "Settlement, not counted": money moving between people, left out of income and expense totals. */
  isSettlement: boolean;
  isShared: boolean;
  sharedTitle: string;
  /** Set once a currency change reset the shares; `equal` shares still follow the amount. */
  shareReset?: "equal" | "custom";
  participants: ParticipantDraft[];
};

/** Props for one row in the Imported Transactions review list. */
export type ImportedTransactionCardProps = {
  transaction: ProviderImportedTransaction;
  categories: Category[];
  isImporting: boolean;
  isIgnoring: boolean;
  isUnignoring: boolean;
  onCategoryChange: (categoryId: string | null) => void;
  onImport: () => void;
  onIgnore: () => void;
  onUnignore: () => void;
};

/** Props for the bulk-action content shown in the Imported Transactions selection bar. */
export type ImportedTransactionSelectionToolbarProps = {
  categories: Category[];
  batchCategoryId: string;
  /** Whether anything (ids or all matching rows) is selected; gates the batch buttons. */
  hasSelection: boolean;
  /** Whether batch actions apply to every matching row rather than the selected ids. */
  allMatching: boolean;
  isPendingFilter: boolean;
  isIgnoredFilter: boolean;
  isImporting: boolean;
  isIgnoring: boolean;
  isUnignoring: boolean;
  /** The last failed batch mutation's error, shown with its per-row failures. */
  batchError: unknown;
  onBatchCategoryChange: (categoryId: string) => void;
  onImportSelected: () => void;
  onIgnoreSelected: () => void;
  onUnignoreSelected: () => void;
};

/** Props for the Imported Transactions tab: the workflow state plus the lookup data and URL-seeded filter it renders with. */
export type ImportedTransactionsTabProps = {
  imported: ReturnType<typeof useImportedTransactionsWorkflow>;
  categories: Category[];
  accounts: Account[];
  /** Status seeded into the filter by the URL's `status` param, or null. */
  initialStatus: string | null;
  /** Changing this remounts the filter `SearchBar` so it re-reads `initialStatus`. */
  searchBarResetKey: number;
  /** Switches the list to the pending status filter (the "Show pending" banner button). */
  onShowPending: () => void;
};
