## Why

Odoo #159 (KNOWN_ISSUES #024/#025): a transaction known only by its day shows, filters and buckets on the wrong calendar day for some viewers. Bare-date writes through `/v1` and MCP are stored at `00:00:00Z`, legacy rows hold the same instants, and Syncfy rows arrive at exactly `12:00:00Z`. The web list display was fixed in #129 (`fix-transaction-date-display`), which made the web correct for real instants but left three server-side sources of wrong instants, and a web-only noon heuristic (`formatTransactionDate`) that hides the time for linked imports.

The owner rejected a date-only column or flag and any dual date/datetime semantics. This change therefore makes one rule hold everywhere: every transaction has one real UTC instant (`Transaction.date`, minute precision or better), local input becomes that instant using the user's effective time zone, and every date comparison is a datetime comparison in that zone.

## What Changes

- Introduce the **effective time zone** and its precedence (request `timeZone`, then profile `User.timeZone`, then UTC). It is the single input to every local-to-UTC conversion and every local-day boundary on the server.
- Add an optional `User.timeZone` (IANA name) profile preference, exposed through the existing profile and preferences surfaces on web, `/v1` and MCP.
- Bare `YYYY-MM-DD` on transaction writes (web API, `/v1`, MCP, notification-model dates) is converted to **12:00 local in the effective zone** instead of `00:00Z`. Datetimes are unchanged.
- Bare `dateFrom`/`dateTo` filters on reports, summaries, `/v1` and MCP search, and the imported-transaction day search, become local calendar days in the effective zone instead of UTC days. Datetime bounds are unchanged.
- Report bucketing, monthly cashflow and summaries default to the effective zone instead of `UTC`. Credit-card billing periods interpret bare date bounds in the effective zone.
- Syncfy imports: `ProviderImportedTransaction.transactionDate` stays the provider fact. When a row whose raw payload is date-only (criterion in `design.md`) becomes a `Transaction`, it is mapped to 12:00 local on that calendar date in the importing user's effective zone (profile zone, else UTC). A genuine timestamp passes through unchanged. Fixture-based contract tests pin both.
- Web: use the profile zone when set, else the device zone, for entry, display, filters and grouping; default new transactions to the current local date and time; remove the noon heuristic; show a subtle zone indicator next to displayed date/time and under the date-time input; initialize and edit the profile zone.
- Credit-card billing keeps its per-account `billingTimeZone` for cycle computation; bare date bounds on billing-period requests resolve to local days in the effective zone.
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
- **Scope**: one PR (see `tasks.md`).

## Owner decisions (approved)

1. **Zone precedence**: explicit request `timeZone` > nullable `User.timeZone` > UTC. The web uses the browser IANA zone only when `User.timeZone` is empty; a configured profile zone is respected by the web (entry, display, filters, grouping).
2. **Profile zone**: nullable `User.timeZone`, one additive migration, validated with `timeZoneSchema`. The web initializes it from the browser only when empty and never overwrites an existing value silently; the user changes it in profile settings.
3. **One canonical UTC datetime** (`Transaction.date`, minute precision). Bare `YYYY-MM-DD` input becomes 12:00 local in the effective zone. New web transactions default to the current local date and time. No mandatory manual time entry.
4. **Bare date range bounds** are local days in the effective zone converted to UTC, on lists, search, reports and month buckets, monthly summaries, credit-card billing periods, REST, `/v1`, MCP and imported-row search. DST-safe (gap resolves forward, overlap to the earlier instant).
5. **Syncfy**: only the date-only placeholder is mapped to 12:00 local on that date in the user's effective zone (profile zone, else UTC). The mapping is gated on the raw payload being date-only (criterion in `design.md`), never on the instant alone; a genuine timestamp is preserved. Fixtures and contract tests pin it.
6. **L1 for legacy rows**: no migration or rewrite. Limitations are documented. The web noon heuristic is removed because L1 display remains date-correct (reasoning in `design.md`).
7. **One PR**. No `dateOnly` field and no parallel date model. A subtle zone indicator is shown next to displayed transaction date and time and under the date-time input.
