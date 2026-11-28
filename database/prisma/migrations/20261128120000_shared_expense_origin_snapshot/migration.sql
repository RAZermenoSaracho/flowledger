-- DropForeignKey
ALTER TABLE "SharedExpense" DROP CONSTRAINT "SharedExpense_transactionId_fkey";

-- AlterTable
ALTER TABLE "SharedExpense" ADD COLUMN     "originCategoryId" TEXT,
ADD COLUMN     "originCurrency" TEXT,
ADD COLUMN     "originGroupId" TEXT,
ADD COLUMN     "originType" "TransactionType",
ALTER COLUMN "transactionId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "SettlementRequest" ADD COLUMN     "linkedTransactionDeletedAt" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "SharedExpense" ADD CONSTRAINT "SharedExpense_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

