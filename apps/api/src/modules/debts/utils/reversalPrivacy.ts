import type { SettlementReversalKeepReason, SettlementReversalOutcome } from "@flowledger/shared";
import type { Prisma } from "@prisma/client";
import { publicUserSelect, publicizeUsers } from "../../users/utils/publicUser.js";

/** Prisma `include` shared by every reversal read. */
export const reversalInclude = {
  requestedBy: { select: publicUserSelect },
  counterparty: { select: publicUserSelect }
} satisfies Prisma.SettlementReversalInclude;

type ReversalRow = Prisma.SettlementReversalGetPayload<{ include: typeof reversalInclude }>;

/** A reversal attempt as one of its two parties sees it: shared facts plus that party's own side only. */
export type ProjectedReversal = {
  id: string;
  settlementRequestId: string | null;
  status: ReversalRow["status"];
  requestedByUserId: string;
  counterpartyUserId: string;
  requestedBy: unknown;
  counterparty: unknown;
  requesterIsDebtor: boolean;
  amount: Prisma.Decimal;
  currency: string;
  sharedExpenseId: string;
  sharedExpenseTitle: string;
  createdAt: Date;
  resolvedAt: Date | null;
  resolvedByUserId: string | null;
  myRole: "debtor" | "creditor";
  iRequested: boolean;
  ownRemovesTransaction: boolean;
  /** The requester's removal consent, shown only to the approving party of a still-open attempt; null otherwise. */
  requesterRemovesTransaction: boolean | null;
  ownOutcome: SettlementReversalOutcome | null;
  ownKeepReason: SettlementReversalKeepReason | null;
  ownRemovedTransactionId: string | null;
};

/**
 * Projects an attempt for `viewerUserId`: the other side's consent, outcome, keep reason and removed transaction id are
 * dropped, so a party only ever learns what happened to their own transaction (the one exception is `requesterRemovesTransaction`, the requester's consent shown to the approver while the attempt is open). Callers load only attempts the viewer is a party of.
 */
export function projectReversalForViewer(row: ReversalRow, viewerUserId: string): ProjectedReversal {
  const viewerIsDebtor = row.requesterIsDebtor ? row.requestedByUserId === viewerUserId : row.counterpartyUserId === viewerUserId;
  const side = viewerIsDebtor ? "debtor" : "creditor";
  const publicRow = publicizeUsers(row);
  return {
    id: row.id,
    settlementRequestId: row.settlementRequestId,
    status: row.status,
    requestedByUserId: row.requestedByUserId,
    counterpartyUserId: row.counterpartyUserId,
    requestedBy: publicRow.requestedBy,
    counterparty: publicRow.counterparty,
    requesterIsDebtor: row.requesterIsDebtor,
    amount: row.amount,
    currency: row.currency,
    sharedExpenseId: row.sharedExpenseId,
    sharedExpenseTitle: row.sharedExpenseTitle,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
    resolvedByUserId: row.resolvedByUserId,
    myRole: side,
    iRequested: row.requestedByUserId === viewerUserId,
    ownRemovesTransaction: viewerIsDebtor ? row.debtorRemovesTransaction : row.creditorRemovesTransaction,
    requesterRemovesTransaction:
      row.status === "requested" && row.requestedByUserId !== viewerUserId
        ? row.requesterIsDebtor
          ? row.debtorRemovesTransaction
          : row.creditorRemovesTransaction
        : null,
    ownOutcome: viewerIsDebtor ? row.debtorOutcome : row.creditorOutcome,
    ownKeepReason: viewerIsDebtor ? row.debtorKeepReason : row.creditorKeepReason,
    ownRemovedTransactionId: viewerIsDebtor ? row.removedDebtorTransactionId : row.removedCreditorTransactionId
  };
}
