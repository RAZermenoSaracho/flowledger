## Why

Odoo #159 (KNOWN_ISSUES #024/#025): a transaction known only by its day shows, filters and buckets on the wrong calendar day for some viewers. Bare-date writes through `/v1` and MCP are stored at `00:00:00Z`, legacy rows hold the same instants, and Syncfy rows arrive at exactly `12:00:00Z`. The web list display was fixed in #129 (`fix-transaction-date-display`), which made the web correct for real instants but left three server-side sources of wrong instants, and a web-only noon heuristic (`formatTransactionDate`) that hides the time for linked imports.

The owner rejected a date-only column or flag and any dual date/datetime semantics. This change therefore makes one rule hold everywhere: every transaction has one real UTC instant (`Transaction.date`, minute precision or better), local input becomes that instant using the user's effective time zone, and every date comparison is a datetime comparison in that zone.

## What Changes

- Introduce the **effective time zone** and its precedence (request `timeZone`, then profile `User.timeZone`, then UTC). It is the single input to every local-to-UTC conversion and every local-day boundary on the server.
- Add an optional `User.timeZone` (IANA name) profile preference, exposed through the existing profile and preferences surfaces on web, `/v1` and MCP.
- Bare `YYYY-MM-DD` on transaction writes (web API, `/v1`, MCP, notification-model dates) is converted to **12:00 local in the effective zone** instead of `00:00Z`. Datetimes are unchanged.
- Bare `dateFrom`/`dateTo` filters on reports, summaries, `/v1` and MCP search, and the imported-transaction day search, become local calendar days in the effective zone instead of UTC days. Datetime bounds are unchanged.
- Report bucketing, monthly cashflow and summaries default to the effective zone instead of `UTC`.
- Syncfy imports: `ProviderImportedTransaction.transactionDate` stays the provider fact. A provider instant at exactly `12:00:00Z` (the only form seen) is a date with no time; when it becomes a `Transaction`, it is mapped to 12:00 local on that calendar date in the importing user's effective zone. Instants with another time of day pass through unchanged. A fixture-based contract test pins this.
- Web: remove the noon heuristic in `formatTransactionDate`, always show date and time, add a subtle zone indicator, and show/edit the profile zone.
- Credit-card billing keeps its per-account `billingTimeZone` (a statement cycle belongs to the card, not to the viewer).
- Historical rows: **no code-level compatibility layer and no automatic migration**. The ambiguity and the options (read as instants, owner-approved scoped rewrite or reset, marker column) are laid out in `design.md` for owner decision.

Not changed: the `Transaction.date` column and type, settlement and notification instants, datetime request/response format (UTC ISO strings), `billingTimeZone`, datasieve.

## Capabilities

### Modified Capabilities
- `transaction-datetime`: effective zone, bare-date conversion, local-day API filters, bucketing default, provider-date mapping, zone indicator; removes the "provider dates show no invented time" requirement.
- `mcp-server`: `search_transactions`, `get_transaction_summary` and `get_report` date and zone semantics.

## Impact

- **Shared**: `schemas/common.ts` (zone-aware date schemas), `schemas/transactions.ts`, `reports.ts`, `auth.ts` (profile `timeZone`).
- **Database**: one additive migration, nullable `User.timeZone`. No data migration and no backfill in this change.
- **API**: new `utils/zonedTime.ts` (extracted from `accounts/utils/creditCardCycle.ts`, which becomes its second consumer), `utils/dateRange.ts`, transaction create/update services, reports `reportFilters`/`read.service`, `transactionCalculations.ts`, `importedTransactionQuery.ts`, transactions import `create.service.ts`, Syncfy util, auth/profile services, `/v1` and MCP controllers/tool descriptions.
- **Web**: `utils/dateTime.ts`, `TransactionDetailsFields.tsx`, list/detail/group displays, profile/settings, API clients (send `timeZone`).
- **Docs**: `docs/api/rest-v1.md`, `docs/api/mcp.md`, `docs/integrations/syncfy.md`, domain pages for transactions and identity, `openspec/specs/{transaction-datetime,mcp-server,credit-card-billing}`.
- **Compatibility**: existing clients that send bare dates keep working, but the stored instant changes from `00:00Z` to local noon, and bare filter days stop being UTC days. Clients that need the old behavior send explicit UTC datetimes.
- **Estimated scope**: three PRs (see `tasks.md`), roughly 35 to 45 files in total.

## Owner decisions required

1. **Effective zone precedence** (design, "Effective time zone"): request `timeZone` > profile `User.timeZone` > UTC. Approve adding the nullable `User.timeZone` (recommended), or defer the profile field and fall back to request zone then UTC only.
2. **Web zone source**: web always sends the device zone (recommended, matches today); the profile zone serves API, MCP and background imports. Alternative: profile zone wins in the web UI (needs Intl-based conversion in the browser, larger scope).
3. **Bare-date writes**: convert to 12:00 local in the effective zone (recommended), or reject bare dates on writes (breaking; the REST docs example and most MCP clients send them).
4. **Bare-date filters**: local day in the effective zone (recommended), or keep UTC days (inconsistent with decision 3).
5. **Syncfy mapping**: noon-UTC provider instants map to 12:00 local in the importing user's effective zone at import-to-transaction time (recommended), versus storing the raw instant (shows 6:00 AM in UTC-6 and the next day at UTC+12 and beyond, which is the bug).
6. **Legacy rows**: choose among L1 (read as instants, no data change, recommended default), L2 (owner-approved reset or rewrite of exact, counted rows after a read-only inspection), L3 (marker column, not recommended). No data operation runs without the exact operation being approved.
7. **PR split**: three PRs as in `tasks.md`, or one.
