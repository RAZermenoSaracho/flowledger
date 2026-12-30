import type { ShareConsequence, ShareCorrection, SharedExpenseInput } from "@flowledger/shared";

export type { ShareConsequence, ShareCorrection };
import type { Prisma, SharedExpenseStatus, TransactionType } from "@prisma/client";
import type { DataSieveQuery } from "datasieve";
import type { RawWhereNode } from "../../../db/sieve.types.js";

/** Element type of a shared-expense input's `participants` array. */
export type ParticipantInput = NonNullable<SharedExpenseInput["participants"]>[number];

/** Plain domain shape for `SharedExpense`, written for datasieve's generic inference (`DataSieveQuery<SharedExpenseListRecord>`). */
export interface SharedExpenseListRecord {
  id: string;
  transactionId: string | null;
  ownerUserId: string;
  title: string;
  totalAmount: number;
  status: SharedExpenseStatus;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Untrusted shape of the decoded `query` request param for `GET /shared-expenses`.
 * Visibility (`ownerUserId = userId OR participants.some.userId = userId`)
 * can't be expressed in DSQL — the `participants` half is a to-many relation
 * filtered by a nested condition — so it's resolved server-side via a
 * precomputed id list before `where` is applied, same pattern as categories/groups.
 */
export type SharedExpensesQueryInput = {
  where?: RawWhereNode;
  sort?: DataSieveQuery<SharedExpenseListRecord>["sort"];
};

/** One participant as the sharing editor sends it: an existing row by `id`, an app user by `userId`, or a manual one by `manualName`. */
export type SharingParticipantInput = {
  id?: string;
  userId?: string | null;
  manualName?: string;
  share: string;
  /** Manual participants only: the owner corrects what was actually paid. Ignored for app users. */
  paidAmount?: string;
};

/** What {@link import("../services/apply.service.js").applySharedExpenseToTransaction} applies: disable sharing, or enable/edit it (omit `participants` to leave them untouched). */
export type SharingInput =
  | { enabled: false }
  | { enabled: true; title?: string; participants?: SharingParticipantInput[] };

/** A participant row with the settlement data the guards need. */
export type GuardParticipant = {
  id: string;
  userId?: string | null;
  participantName: string;
  acceptance: string;
  shareAmount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  settlementRequests: { id: string; status: string; amount: Prisma.Decimal }[];
  currency: string;
  corrections?: Prisma.JsonValue;
};

/** Fields of a shared expense that {@link sharedExpenseOrigin} reads: the attached transaction, else the detach-time snapshot columns. */
export type SharedExpenseOriginInput = {
  transaction?: {
    type: TransactionType;
    executionCurrency?: string;
    groupId?: string | null;
    categoryId?: string | null;
    date?: Date;
  } | null;
  originType?: TransactionType | null;
  originCurrency?: string | null;
  originGroupId?: string | null;
  originCategoryId?: string | null;
  originTransactionDeletedAt?: Date | null;
  originDate?: Date | null;
};

/** Type, currency, group and category of a shared expense's original transaction; `deleted` when only the snapshot remains. */
export type SharedExpenseOrigin = {
  type: TransactionType | null;
  currency: string | null;
  groupId: string | null;
  categoryId: string | null;
  /** The original's current date while it exists, else the date stored when it was removed; never fabricated. */
  date: Date | null;
  deleted: boolean;
  /** When the original was deleted; `null` while attached and for expenses detached before the timestamp existed. */
  deletedAt: Date | null;
};
