import type { ShareCorrection } from "@flowledger/shared";
import type { PublicUser } from "./users.types";
import type { SHARE_ACCEPTANCES, ParticipantStatus, SharedExpenseStatus, TransactionType } from "@flowledger/shared";
import type { Transaction } from "./transactions.types";

/** A participant's response state on a share. */
export type ShareAcceptance = (typeof SHARE_ACCEPTANCES)[number];

/** Participant record shape on a shared expense. */
export type SharedExpenseParticipant = {
  id: string;
  userId?: string | null;
  participantName: string;
  currency: string;
  /** Exact decimal string in the share's `currency`. */
  shareAmount: string;
  /** Exact decimal string in the share's `currency`. */
  paidAmount: string;
  corrections?: ShareCorrection[] | null;
  /** All corrections ever made; `corrections` holds only the latest 100. */
  correctionsCount?: number;
  status: ParticipantStatus;
  /** Consent state; manual participants are always `accepted`. Absent only in payloads that predate consent. */
  acceptance?: ShareAcceptance;
  /** Sent only on the viewer's own rows: the category they filed the share under. */
  categoryId?: string | null;
};

/** Transaction fields every viewer of a shared expense gets; the owner also receives the rest of the {@link Transaction}. */
export type SharedExpenseTransaction = Pick<
  Transaction,
  "id" | "name" | "amount" | "executionCurrency" | "type" | "date" | "categoryId" | "groupId"
> & {
  /** A refund's shares take expense categories; the owner's offset category itself is not always sent. */
  isRefund?: boolean;
};

/** Shared expense record shape. */
export type SharedExpense = {
  id: string;
  /** `null` once the original transaction was deleted. */
  transactionId: string | null;
  /** True once the original transaction was deleted; the `origin*` snapshot then replaces `transaction`. */
  originTransactionDeleted?: boolean;
  /** ISO time the original was deleted; `null` for expenses detached before it was recorded. */
  originTransactionDeletedAt?: string | null;
  originType?: TransactionType | null;
  originCurrency?: string | null;
  /** Hidden (`null`) from viewers outside the Group. */
  originGroupId?: string | null;
  originCategoryId?: string | null;
  ownerUserId: string;
  title: string;
  /** Exact decimal string in the transaction's currency. */
  totalAmount: string;
  status: SharedExpenseStatus;
  transaction?: SharedExpenseTransaction | null;
  owner?: PublicUser;
  /** The deleted original's date; `null` while it exists or when it was never stored. */
  originDate?: string | null;
  participants: SharedExpenseParticipant[];
  createdAt: string;
  updatedAt: string;
};
