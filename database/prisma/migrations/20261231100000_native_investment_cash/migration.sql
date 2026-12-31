DO $$
DECLARE n integer;
BEGIN
  LOCK TABLE "Account", "Holding", "ManualPricePoint", "Transaction", "ProviderAccount" IN SHARE ROW EXCLUSIVE MODE;

  SELECT count(*) INTO n FROM "Account" a
  WHERE a."type" IN ('investment', 'crypto') AND (
    EXISTS (SELECT 1 FROM "Transaction" t WHERE t."accountId" = a."id" OR t."transferToAccountId" = a."id")
    OR EXISTS (SELECT 1 FROM "ProviderAccount" p WHERE p."accountId" = a."id")
    OR (SELECT count(*) FROM "Holding" h WHERE h."accountId" = a."id" AND h."kind" = 'fiat' AND h."code" = a."currency") > 1
    OR EXISTS (SELECT 1 FROM "Holding" h WHERE h."accountId" = a."id" AND h."kind" = 'fiat'
               AND h."code" <> a."currency" AND upper(trim(h."code")) = upper(trim(a."currency")))
    OR EXISTS (SELECT 1 FROM "Holding" h WHERE h."accountId" = a."id" AND h."userId" <> a."userId")
    OR EXISTS (SELECT 1 FROM "Holding" h JOIN "ManualPricePoint" p ON p."holdingId" = h."id"
               WHERE h."accountId" = a."id" AND h."kind" = 'fiat' AND h."code" = a."currency")
  );
  IF n > 0 THEN
    RAISE EXCEPTION 'native cash migration stopped: % investment or crypto account(s) need a manual look', n;
  END IF;

  INSERT INTO "TransactionCorrection" ("id", "transactionId", "userId", "action", "previous", "corrected", "createdAt")
  SELECT 'cash-migration-' || a."id", a."id", a."userId", 'update',
         jsonb_build_object('initialBalance', trim_scale(a."initialBalance")::text, 'cashHolding', to_jsonb(h)),
         jsonb_build_object('initialBalance', trim_scale(COALESCE(h."quantity", 0))::text,
                            'reason', 'cash_migration', 'transactionIds', '[]'::jsonb),
         now() AT TIME ZONE 'UTC'
  FROM "Account" a
  LEFT JOIN "Holding" h ON h."accountId" = a."id" AND h."kind" = 'fiat' AND h."code" = a."currency"
  WHERE a."type" IN ('investment', 'crypto') AND (h."id" IS NOT NULL OR a."initialBalance" <> 0);

  UPDATE "Account" a
  SET "initialBalance" = (c."corrected" ->> 'initialBalance')::numeric
  FROM "TransactionCorrection" c
  WHERE c."id" = 'cash-migration-' || a."id";

  DELETE FROM "Holding" h USING "Account" a
  WHERE h."accountId" = a."id" AND a."type" IN ('investment', 'crypto')
    AND h."kind" = 'fiat' AND h."code" = a."currency";
END $$;
