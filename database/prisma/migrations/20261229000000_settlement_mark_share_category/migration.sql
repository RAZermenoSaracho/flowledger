-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN "isSettlement" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SharedExpenseParticipant" ADD COLUMN "categoryId" TEXT;

-- CreateIndex
CREATE INDEX "SharedExpenseParticipant_categoryId_idx" ON "SharedExpenseParticipant"("categoryId");

-- AddForeignKey
ALTER TABLE "SharedExpenseParticipant" ADD CONSTRAINT "SharedExpenseParticipant_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Data statement (owner approval required before staging or production): mark the existing settlement payment records.
-- Both sides of a `settlement_payment` relation are payments; records with sharing attached are left unmarked.
UPDATE "Transaction" t SET "isSettlement" = true
WHERE (
    EXISTS (SELECT 1 FROM "SettlementRequest" s WHERE s."debtorTransactionId" = t."id" OR s."creditorTransactionId" = t."id")
    OR EXISTS (SELECT 1 FROM "TransactionRelation" r WHERE r."relationType" = 'settlement_payment' AND (r."transactionId" = t."id" OR r."relatedTransactionId" = t."id"))
  )
  AND NOT EXISTS (SELECT 1 FROM "SharedExpense" e WHERE e."transactionId" = t."id");
