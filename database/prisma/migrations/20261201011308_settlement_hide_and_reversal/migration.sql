-- CreateEnum
CREATE TYPE "SettlementReversalStatus" AS ENUM ('requested', 'approved', 'rejected', 'cancelled', 'voided');

-- CreateEnum
CREATE TYPE "SettlementReversalOutcome" AS ENUM ('removed', 'kept', 'already_deleted', 'not_applicable');

-- CreateEnum
CREATE TYPE "SettlementReversalKeepReason" AS ENUM ('not_consented', 'link_mismatch', 'corrected', 'category_changed', 'shared_expense_attached', 'modified_after_consent', 'relation_missing');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'settlement_reversal_requested';
ALTER TYPE "NotificationType" ADD VALUE 'settlement_reversal_approved';
ALTER TYPE "NotificationType" ADD VALUE 'settlement_reversal_rejected';
ALTER TYPE "NotificationType" ADD VALUE 'settlement_reversal_cancelled';

-- AlterEnum
ALTER TYPE "SettlementStatus" ADD VALUE 'reversed';

-- AlterTable
ALTER TABLE "SettlementRequest" ADD COLUMN     "hiddenByCreditorAt" TIMESTAMP(3),
ADD COLUMN     "hiddenByDebtorAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SettlementReversal" (
    "id" TEXT NOT NULL,
    "settlementRequestId" TEXT,
    "openSlot" TEXT,
    "status" "SettlementReversalStatus" NOT NULL DEFAULT 'requested',
    "requestedByUserId" TEXT NOT NULL,
    "counterpartyUserId" TEXT NOT NULL,
    "requesterIsDebtor" BOOLEAN NOT NULL,
    "debtorRemovesTransaction" BOOLEAN NOT NULL DEFAULT false,
    "creditorRemovesTransaction" BOOLEAN NOT NULL DEFAULT false,
    "debtorConsentTxUpdatedAt" TIMESTAMP(3),
    "creditorConsentTxUpdatedAt" TIMESTAMP(3),
    "debtorOutcome" "SettlementReversalOutcome",
    "creditorOutcome" "SettlementReversalOutcome",
    "debtorKeepReason" "SettlementReversalKeepReason",
    "creditorKeepReason" "SettlementReversalKeepReason",
    "removedDebtorTransactionId" TEXT,
    "removedCreditorTransactionId" TEXT,
    "amount" DECIMAL(38,18) NOT NULL,
    "currency" TEXT NOT NULL,
    "sharedExpenseId" TEXT NOT NULL,
    "sharedExpenseTitle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,

    CONSTRAINT "SettlementReversal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SettlementReversal_openSlot_key" ON "SettlementReversal"("openSlot");

-- CreateIndex
CREATE INDEX "SettlementReversal_settlementRequestId_idx" ON "SettlementReversal"("settlementRequestId");

-- CreateIndex
CREATE INDEX "SettlementReversal_requestedByUserId_createdAt_idx" ON "SettlementReversal"("requestedByUserId", "createdAt");

-- CreateIndex
CREATE INDEX "SettlementReversal_counterpartyUserId_createdAt_idx" ON "SettlementReversal"("counterpartyUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "SettlementReversal" ADD CONSTRAINT "SettlementReversal_settlementRequestId_fkey" FOREIGN KEY ("settlementRequestId") REFERENCES "SettlementRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementReversal" ADD CONSTRAINT "SettlementReversal_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SettlementReversal" ADD CONSTRAINT "SettlementReversal_counterpartyUserId_fkey" FOREIGN KEY ("counterpartyUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
