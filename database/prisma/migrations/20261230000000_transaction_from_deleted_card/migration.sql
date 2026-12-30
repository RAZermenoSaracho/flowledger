-- Marks card income whose card was deleted, so it stays a card credit.
ALTER TABLE "Transaction" ADD COLUMN "fromDeletedCard" BOOLEAN NOT NULL DEFAULT false;
