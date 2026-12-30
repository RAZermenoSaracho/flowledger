-- Additive: existing rows keep their values, with an unknown currency.
ALTER TABLE "Transaction" ADD COLUMN "valueCurrency" TEXT;
