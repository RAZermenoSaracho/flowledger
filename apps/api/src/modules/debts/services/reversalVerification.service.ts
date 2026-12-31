import type { Prisma } from "@prisma/client";
import { decideReversalSide, type ReversalSideDecision } from "../utils/reversalVerification.js";

/** The request and attempt columns the verification reads. */
type VerificationRequest = {
  debtorUserId: string;
  creditorUserId: string;
  debtorTransactionId: string | null;
  creditorTransactionId: string | null;
  debtorCategoryId: string | null;
  creditorCategoryId: string | null;
  debtorAccountId: string | null;
  creditorAccountId: string | null;
  linkedTransactionDeletedAt: Date | null;
};
type VerificationConsent = { consented: boolean; consentTxUpdatedAt: Date | null };

/** A side's verdict plus the transaction id to delete when it is `removed`. */
export type VerifiedSide = ReversalSideDecision & { transactionId: string | null };

/**
 * Read-only verification of one side's settlement transaction inside the caller's transaction (see `decideReversalSide`
 * for the rule and the keep-reason order). Run for BOTH sides before deleting either: deleting one transaction cascades
 * its `TransactionRelation` pair, which would otherwise fail the other side's relation check.
 */
export async function verifyReversalTransaction(
  tx: Prisma.TransactionClient,
  request: VerificationRequest,
  side: "debtor" | "creditor",
  consent: VerificationConsent
): Promise<VerifiedSide> {
  const debtor = side === "debtor";
  const userId = debtor ? request.debtorUserId : request.creditorUserId;
  const transactionId = debtor ? request.debtorTransactionId : request.creditorTransactionId;
  const bothLinked = request.debtorTransactionId !== null && request.creditorTransactionId !== null;
  const owned = transactionId
    ? await tx.transaction.findFirst({
        where: { id: transactionId, userId },
        select: { categoryId: true, updatedAt: true, sharedExpense: { select: { id: true } } }
      })
    : null;
  const [correction, relation] = await Promise.all([
    transactionId ? tx.transactionCorrection.count({ where: { transactionId, userId } }) : 0,
    transactionId && bothLinked
      ? tx.transactionRelation.count({
          where: {
            relationType: "settlement_payment",
            OR: [
              { transactionId: request.debtorTransactionId!, relatedTransactionId: request.creditorTransactionId! },
              { transactionId: request.creditorTransactionId!, relatedTransactionId: request.debtorTransactionId! }
            ]
          }
        })
      : 0
  ]);

  const decision = decideReversalSide({
    direct: request.debtorAccountId === null && request.creditorAccountId === null,
    linkedTransactionId: transactionId,
    linkedTransactionDeleted: request.linkedTransactionDeletedAt !== null,
    ownedTransaction: owned ? { categoryId: owned.categoryId, updatedAt: owned.updatedAt } : null,
    expectedCategoryId: debtor ? request.debtorCategoryId : request.creditorCategoryId,
    hasCorrection: correction > 0,
    hasSharedExpense: Boolean(owned?.sharedExpense),
    consented: consent.consented,
    consentTxUpdatedAt: consent.consentTxUpdatedAt,
    relationRequired: bothLinked,
    relationExists: relation > 0
  });
  return { ...decision, transactionId };
}
