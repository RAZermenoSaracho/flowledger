## Context

Line numbers refer to 3810b42b. Every account already gets `currentBalance` from `calculateAccountBalance` (`transactions/utils/transactionCalculations.ts:110`, `accounts/services/read.service.ts:180`, `reports/services/financialOverview.service.ts:82`). Holding accounts alone discard it in favour of `valueAccountHoldings` (`accounts/services/holdings.read.service.ts:66`).

## Decisions

**D1. One term in one function.** `valueAccountHoldings` adds the account balance to `value`, and the aggregate gains `cash`, so `value = cash + sum of holding values`. The list, account page, goals, net worth, `/v1` and MCP read that value already. No new column, ledger or cash module.

**D2. No own-currency cash holding.** The holdings service refuses kind `fiat` with `code` equal to the account currency, and an account currency change that would produce one. This is what makes double counting impossible.

**D3. Other currencies.** USD inside an MXN broker stays a `fiat` holding, valued at the rate. Account transactions move account-currency cash only. A currency conversion inside the account is a later trade (Swap). Stablecoins remain `crypto` holdings.

**D4. Special cases removed.** The hidden initial balance (`useAccountForm.ts:101`, `:119`, `accountValidation.ts:17`, `AccountDetailPage.tsx:247`), the `investment_without_holdings` disclosure (`financialOverview.service.ts:95-105`, `financialDisclosures.ts:9`) and the goal's "no holdings means partial" (`read.service.ts:206`). Added: the cash term, the D2 refusal, cash in the allocation report (`assetAllocation.service.ts:52-65`).

**D5. Corrections.** The opening balance is edited as on any account and recorded in the history (`update.service.ts:171`). Cash may be negative after ordinary movements; it is shown, never clamped.

**D6. Linked accounts.** A linked holding account would follow the bank rules: the fetched balance is cash (`bank-balance-snapshot`). None exists. The provider balance could include securities: ponytail: if a provider ever reports cash plus securities as one balance, holdings entered by hand would count twice; decide with the first such provider.

**D7. Deletion, archiving, type change.** Unchanged. Archived accounts stay excluded and are already disclosed when their balance is not zero.

**D8. Release 8.1** goes out unchanged, and 8.2 follows. `acceptsCrypto` and price points are independent of cash, and fiat in a crypto account is still needed for other currencies.

**D9. Later trades (8.4 to 8.6).** A Buy is an ordinary transaction that `transactionBalanceDelta` subtracts, plus units moved into a holding; a Sell adds. The insufficient-cash check sits in the trade write, in the same serializable transaction: the running cash balance from the trade date onwards must cover the cost, so a back-dated Buy cannot spend money deposited later. Ordinary edits stay unblocked. Nothing here has to be undone.

## Migration

**Approved by the owner on 2026-12-30**, the statement and its rollback exactly as written below: rehearsal on a private copy of a production backup, then staging, then production only through the signed release. Any change to the SQL needs a new approval. The statement is `database/prisma/migrations/20261231100000_native_investment_cash/migration.sql`, byte for byte (SHA-256 `9d97588f7f0811c5b6be23b94a05e9d4c50e57d3c0bf775e1b6e6dcd34f4b975`).

Measured on a restored backup: 8 accounts (7 investment, 1 crypto), all manual, none archived, none with a transaction; 2 with a cash entry and opening balance 0; 2 with a nonzero, ignored opening balance, holdings and no cash entry; 4 with neither; no other-currency cash, goals or pending imports.

With no transactions, "opening balance = cash shown today" needs no arithmetic over transactions.

| Account | Opening balance after | Value | Lost or recorded |
|---|---|---|---|
| Cash entry (2) | the entry's quantity | unchanged | entry kept in the history row |
| Ignored opening, no cash entry (2) | 0 | unchanged | old figure kept in the history row |
| Neither (4) | 0, untouched | unchanged | nothing |
| Archived, or with a savings goal | as above | unchanged | as above |
| Other-currency cash, stablecoins | untouched | unchanged | nothing |
| Anything in the stop list | migration stops | - | nothing changes |

It stops, changing nothing, if any investment or crypto account has: a transaction on either leg; a bank link (imported rows reach an account only through one); more than one cash entry in its currency; a cash entry whose code differs from its currency only by case or spaces; a holding owned by another user; or a price history on its own-currency cash entry, which deleting the entry would erase. Deleted accounts no longer exist, so nothing applies to them.

```sql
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
```

`initialBalance` and `quantity` are both `Decimal(38,18)`, so nothing rounds. Times are written in UTC, as the application writes them. `Account.updatedAt` is left alone. The account page lists each row under "Opening balance changes" as "Cash became the account balance, before to after".

**If a case appears before the release**, the statement raises and changes nothing. A failed migration stops the deploy before restart and blocks later migrations until `prisma migrate resolve --rolled-back`, so this read-only count is run before the tag is signed and must return 0:

```sql
SELECT count(*) FROM "Account" a
WHERE a."type" IN ('investment', 'crypto') AND (
  EXISTS (SELECT 1 FROM "Transaction" t WHERE t."accountId" = a."id" OR t."transferToAccountId" = a."id")
  OR EXISTS (SELECT 1 FROM "ProviderAccount" p WHERE p."accountId" = a."id")
  OR (SELECT count(*) FROM "Holding" h WHERE h."accountId" = a."id" AND h."kind" = 'fiat' AND h."code" = a."currency") > 1
  OR EXISTS (SELECT 1 FROM "Holding" h WHERE h."accountId" = a."id" AND h."kind" = 'fiat'
             AND h."code" <> a."currency" AND upper(trim(h."code")) = upper(trim(a."currency")))
  OR EXISTS (SELECT 1 FROM "Holding" h WHERE h."accountId" = a."id" AND h."userId" <> a."userId")
  OR EXISTS (SELECT 1 FROM "Holding" h JOIN "ManualPricePoint" p ON p."holdingId" = h."id"
             WHERE h."accountId" = a."id" AND h."kind" = 'fiat' AND h."code" = a."currency"));
```

**Rejected alternative:** keep every opening balance and only delete cash entries. The 2 cash amounts would become 0 and the 2 ignored openings would suddenly count.

**Rollback** (run by hand with the previous code). It restores the holdings with their ids and timestamps and the exact opening balances. It stops if a migrated account has since been given another opening balance, another currency than its restored cash entry, or a transaction; accounts deleted since are skipped. Prisma still records the migration as applied.

```sql
DO $$
DECLARE n integer;
BEGIN
  LOCK TABLE "Account", "Holding", "Transaction" IN SHARE ROW EXCLUSIVE MODE;

  SELECT count(*) INTO n FROM "TransactionCorrection" c
  JOIN "Account" a ON c."id" = 'cash-migration-' || a."id"
  WHERE a."initialBalance" <> (c."corrected" ->> 'initialBalance')::numeric
     OR (a."currency" <> (c."previous" -> 'cashHolding' ->> 'code'))
     OR EXISTS (SELECT 1 FROM "Transaction" t WHERE t."accountId" = a."id" OR t."transferToAccountId" = a."id");
  IF n > 0 THEN
    RAISE EXCEPTION 'native cash rollback stopped: % account(s) changed since the migration', n;
  END IF;

  INSERT INTO "Holding"
  SELECT (jsonb_populate_record(NULL::"Holding", c."previous" -> 'cashHolding')).*
  FROM "TransactionCorrection" c
  JOIN "Account" a ON c."id" = 'cash-migration-' || a."id"
  WHERE c."previous" ->> 'cashHolding' IS NOT NULL;

  UPDATE "Account" a
  SET "initialBalance" = (c."previous" ->> 'initialBalance')::numeric
  FROM "TransactionCorrection" c
  WHERE c."id" = 'cash-migration-' || a."id";

  DELETE FROM "TransactionCorrection" WHERE "id" LIKE 'cash-migration-%';
END $$;
```

## Rehearsal

`rehearse.sh <backup dump>` (this folder), on a private production backup. It starts its own temporary Postgres (a new data directory, a socket in it, no TCP port), restores there, applies the migrations that precede this one, takes a snapshot, runs the statement read from this file, asserts, runs the rollback, asserts that `Account`, `Holding` and `TransactionCorrection` are identical to the snapshot, checks that a transaction, a bank link, a mismatched cash code and a price history on a cash entry each stop the statement, and removes the temporary server. It prints counts only. Net worth and balances are then compared through the application: previous code on the snapshot, this code on a migrated copy.

**Result, 2026-12-30, passed:** of 8 holding accounts, 2 cash entries became opening balances, 2 ignored opening balances became 0 with the old value in the history and 4 were untouched; the rollback left the three tables identical; all four stop cases stopped. Through the application, with the same fixed rates in both runs, all 45 account values and the net worth of all 12 users were equal before (8.1 code) and after.

## Risks

- [The old code keeps running between the migration and the restart, which includes the build] -> minutes, not seconds. It shows the migrated accounts without their cash, and a cash entry written then is shown by the new code, which only allows removing it. Do not edit investment or crypto accounts during the deploy.
- [A negative cash balance lowers the account value] -> shown and disclosed; it points at a missing deposit or a wrong opening balance.
