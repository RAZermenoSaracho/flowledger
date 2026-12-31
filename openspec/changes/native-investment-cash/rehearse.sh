#!/usr/bin/env bash
# Rehearses the native cash migration and its rollback (design.md) on a restored backup, in a temporary Postgres of its
# own (new data directory, socket only), so no running server is touched. Run only after the owner has approved the SQL.
# Prints counts, never names or amounts. Needs initdb and pg_ctl on PATH and the repository's node_modules.
set -euo pipefail

dump=${1:?usage: rehearse.sh <pg_dump -Fc file>}
here=$(cd "$(dirname "$0")" && pwd)
db="flowledger_rehearsal"
# A short path: a Unix socket path is limited to about 100 characters.
work=$(mktemp -d /tmp/rehearse.XXXXXX)
# Nothing inherited may point a client at another server.
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGDATABASE PGUSER PGPASSWORD
export PGHOST="$work" PGPORT=54329

cleanup() {
  if [ -f "$work/data/postmaster.pid" ]; then pg_ctl -D "$work/data" -m immediate stop >/dev/null; fi
  rm -r "$work"
}
trap cleanup EXIT

# The migration and the rollback are the 1st and 3rd sql blocks of design.md; the 2nd is the read-only count.
block() { awk -v want="$1" '/^```sql$/ { n++; on = (n == want); next } /^```$/ { on = 0 } on' "$here/design.md"; }
block 1 >"$work/up.sql"
block 2 >"$work/count.sql"
block 3 >"$work/down.sql"

export LC_ALL=C
initdb -D "$work/data" --auth=trust --locale=C --encoding=UTF8 >/dev/null
pg_ctl -D "$work/data" -l "$work/server.log" -w -o "-c listen_addresses='' -k $work -p $PGPORT" start >/dev/null
createdb "$db"
pg_restore --no-owner --no-privileges -d "$db" "$dump"
run() { psql -X -q -v ON_ERROR_STOP=1 -d "$db" "$@"; }

# The migrations the release applies before this one, from a copy without it (run from $work: no .env is read).
cp -R "$here/../../../database/prisma/schema.prisma" "$here/../../../database/prisma/migrations" "$work/"
find "$work/migrations" -maxdepth 1 -name '*_native_investment_cash' -exec rm -r {} +
(cd "$work" && DATABASE_URL="postgresql://$(id -un)@localhost:$PGPORT/$db?host=$work" \
  "$here/../../../node_modules/.bin/prisma" migrate deploy --schema "$work/schema.prisma" | grep -E 'migration|[0-9]{14}_')

run <<'SQL'
CREATE SCHEMA rehearsal;
CREATE TABLE rehearsal.account AS TABLE public."Account";
CREATE TABLE rehearsal.holding AS TABLE public."Holding";
CREATE TABLE rehearsal.correction AS TABLE public."TransactionCorrection";
CREATE TABLE rehearsal.expected AS
  SELECT a."id", COALESCE(h."quantity", 0) AS cash, (h."id" IS NOT NULL OR a."initialBalance" <> 0) AS recorded
  FROM public."Account" a
  LEFT JOIN public."Holding" h ON h."accountId" = a."id" AND h."kind" = 'fiat' AND h."code" = a."currency"
  WHERE a."type" IN ('investment', 'crypto');
SELECT count(*) AS holding_accounts, count(*) FILTER (WHERE recorded) AS to_record, count(*) FILTER (WHERE cash <> 0) AS with_cash
FROM rehearsal.expected;
SQL

test "$(run -At -f "$work/count.sql")" = "0"
run -f "$work/up.sql"

run <<'SQL'
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM rehearsal.expected e JOIN public."Account" a USING ("id") WHERE a."initialBalance" <> e.cash) THEN
    RAISE EXCEPTION 'cash after differs from cash shown before';
  END IF;
  IF (SELECT count(*) FROM public."Account") <> (SELECT count(*) FROM rehearsal.account)
     OR EXISTS (SELECT 1 FROM rehearsal.account s JOIN public."Account" a USING ("id")
                WHERE to_jsonb(a) - 'initialBalance' <> to_jsonb(s) - 'initialBalance'
                   OR (a."initialBalance" <> s."initialBalance" AND a."type" NOT IN ('investment', 'crypto'))) THEN
    RAISE EXCEPTION 'something else changed on an account';
  END IF;
  IF EXISTS (
    (SELECT to_jsonb(s) FROM rehearsal.holding s JOIN rehearsal.account a ON a."id" = s."accountId"
       WHERE NOT (a."type" IN ('investment', 'crypto') AND s."kind" = 'fiat' AND s."code" = a."currency")
     EXCEPT SELECT to_jsonb(h) FROM public."Holding" h)
    UNION ALL
    (SELECT to_jsonb(h) FROM public."Holding" h EXCEPT SELECT to_jsonb(s) FROM rehearsal.holding s)
  ) OR EXISTS (SELECT 1 FROM public."Holding" h JOIN public."Account" a ON a."id" = h."accountId"
               WHERE a."type" IN ('investment', 'crypto') AND h."kind" = 'fiat' AND h."code" = a."currency") THEN
    RAISE EXCEPTION 'holdings differ from the expected ones';
  END IF;
  IF (SELECT count(*) FROM public."TransactionCorrection" c JOIN public."Account" a
        ON c."id" = 'cash-migration-' || a."id" AND c."transactionId" = a."id" AND c."userId" = a."userId")
     <> (SELECT count(*) FROM rehearsal.expected WHERE recorded) THEN
    RAISE EXCEPTION 'history rows missing or owned by someone else';
  END IF;
END $$;
SQL
run -At <<'SQL'
SELECT 'entries turned into opening balances: ' || count(*) FILTER (WHERE c."previous" ->> 'cashHolding' IS NOT NULL)
    || ', ignored openings set to 0: ' || count(*) FILTER (WHERE c."previous" ->> 'cashHolding' IS NULL
         AND c."corrected" ->> 'initialBalance' = '0' AND (c."previous" ->> 'initialBalance')::numeric = s."initialBalance")
    || ', untouched: ' || (SELECT count(*) FROM rehearsal.expected WHERE NOT recorded)
FROM public."TransactionCorrection" c JOIN rehearsal.account s ON c."id" = 'cash-migration-' || s."id";
SQL
echo "migration: ok"

run -f "$work/down.sql"
for pair in 'Account account' 'Holding holding' 'TransactionCorrection correction'; do
  read -r table copy <<<"$pair"
  different=$(run -At -c "SELECT count(*) FROM (
    (TABLE public.\"$table\" EXCEPT ALL TABLE rehearsal.$copy) UNION ALL (TABLE rehearsal.$copy EXCEPT ALL TABLE public.\"$table\")) d")
  test "$different" = "0"
done
echo "rollback: identical"

# Each case the statement must stop on; the change is rolled back with the failed session.
own='FROM "Account" a WHERE a."id" = h."accountId" AND h."kind" = '\''fiat'\'' AND h."code" = a."currency"'
stops() {
  if { echo 'BEGIN;'; echo "$2;"; cat "$work/up.sql"; echo 'ROLLBACK;'; } | run >/dev/null 2>"$work/guard.log"; then
    echo "guard ($1): did NOT stop" >&2
    exit 1
  fi
  grep -q 'native cash migration stopped' "$work/guard.log"
  echo "guard ($1): stopped"
}
holding_account='SELECT a."id" FROM "Account" a WHERE a."type" IN ('\''investment'\'', '\''crypto'\'') LIMIT 1'
stops "transaction" "UPDATE \"Transaction\" SET \"accountId\" = ($holding_account) WHERE \"id\" = (SELECT \"id\" FROM \"Transaction\" LIMIT 1)"
stops "bank link" "INSERT INTO \"ProviderAccount\" (\"id\", \"userId\", \"accountId\", \"provider\", \"providerCredentialId\", \"providerAccountId\", \"updatedAt\")
  SELECT 'rehearsal', a.\"userId\", a.\"id\", 'syncfy', 'rehearsal', 'rehearsal', now() FROM \"Account\" a WHERE a.\"id\" = ($holding_account)"
if [ "$(run -At -c 'SELECT count(*) FROM rehearsal.expected WHERE cash <> 0')" != "0" ]; then
  stops "code case" "UPDATE \"Holding\" h SET \"code\" = lower(h.\"code\") $own"
  stops "price history" "INSERT INTO \"ManualPricePoint\" (\"id\", \"holdingId\", \"price\", \"currency\", \"pricedAt\")
    SELECT 'rehearsal-' || h.\"id\", h.\"id\", 1, h.\"code\", now() FROM \"Holding\" h, \"Account\" a
    WHERE a.\"id\" = h.\"accountId\" AND h.\"kind\" = 'fiat' AND h.\"code\" = a.\"currency\""
fi
