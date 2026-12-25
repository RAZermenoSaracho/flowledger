-- AlterTable
ALTER TABLE "Transaction" ALTER COLUMN "exchangeRate" DROP NOT NULL,
ALTER COLUMN "exchangeRate" DROP DEFAULT,
ALTER COLUMN "amountInPreferredCurrency" DROP NOT NULL;
