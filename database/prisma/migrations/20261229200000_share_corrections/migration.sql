ALTER TABLE "SharedExpenseParticipant" ADD COLUMN "corrections" JSONB;
ALTER TABLE "SharedExpense" ADD COLUMN "originDate" TIMESTAMP(3);
