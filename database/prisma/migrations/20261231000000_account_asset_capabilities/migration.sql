-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "acceptsCrypto" BOOLEAN NOT NULL DEFAULT false;

-- Investment accounts (archived included) that hold crypto today keep accepting it.
UPDATE "Account" SET "acceptsCrypto" = true
WHERE "type" = 'investment'
  AND EXISTS (SELECT 1 FROM "Holding" WHERE "Holding"."accountId" = "Account"."id" AND "Holding"."kind" = 'crypto');

-- CreateTable
CREATE TABLE "ManualPricePoint" (
    "id" TEXT NOT NULL,
    "holdingId" TEXT NOT NULL,
    "price" DECIMAL(38,18) NOT NULL,
    "currency" TEXT NOT NULL,
    "pricedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManualPricePoint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ManualPricePoint_holdingId_idx" ON "ManualPricePoint"("holdingId");

-- AddForeignKey
ALTER TABLE "ManualPricePoint" ADD CONSTRAINT "ManualPricePoint_holdingId_fkey" FOREIGN KEY ("holdingId") REFERENCES "Holding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The manual price in place today survives its next edit.
INSERT INTO "ManualPricePoint" ("id", "holdingId", "price", "currency", "pricedAt")
SELECT gen_random_uuid()::text, "id", "manualUnitPrice", "manualPriceCurrency", "manualPricedAt"
FROM "Holding"
WHERE "manualUnitPrice" IS NOT NULL;
