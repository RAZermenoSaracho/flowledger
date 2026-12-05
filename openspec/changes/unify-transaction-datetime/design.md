## Context

Already true on `razs_ai` (from #129 and earlier work): `Transaction.date` is a UTC `DateTime`; the web converts local input to a UTC instant, filters with local-day and local-minute bounds, shows local date and time, and sends the device zone for monthly cashflow. `calculateMonthlyCashflow` and `creditCardCycle.ts` already bucket with `Intl.DateTimeFormat`. What is still wrong or inconsistent:

| Source | Current behavior | Site |
|---|---|---|
| Bare-date write | `new Date("YYYY-MM-DD")` is `00:00Z` | `transactions/services/create.service.ts:34`, update service, `dateStringSchema` (`shared/schemas/common.ts`) |
| Bare-date filter | UTC day | `utils/dateRange.ts`, `reports/utils/reportFilters`, `mcp/utils/transactionsQuery.ts` |
| Imported day search | UTC start, `setUTCDate` next day | `transactions/utils/importedTransactionQuery.ts:119-122` |
| Report bucket default | `UTC` | `transactionCalculations.ts:137`, `reports/services/read.service.ts:374` |
| Syncfy date | `dt_transaction` Unix seconds, passed through `unixTimestampToDate` | `syncfy.client.ts:181`, `syncfyHttp.ts:70`; copied to `Transaction.date` at `transactions/services/create.service.ts:171` |
| Web display | noon heuristic hides the time for an unedited linked import | `apps/web/src/utils/dateTime.ts` `formatTransactionDate` |
| Profile | no zone preference | `User` model |

## Goals / Non-Goals

**Goals:** one canonical instant per transaction; one place that resolves a zone; datetime comparisons everywhere; no parallel date-only model; no invented precision for historical or provider data.

**Non-Goals:** a date-only column or flag; changing `billingTimeZone`; touching settlement/notification instants; per-account zones; datasieve changes; live Syncfy testing.

## Decisions

### Effective time zone

Precedence, highest first:

1. **Explicit request zone**: a `timeZone` field (shared `timeZoneSchema`, already used by reports) on writes and date-filtered reads, on web API, `/v1` and MCP tools. The web sends the device's IANA zone. A different explicit zone wins, so a traveling user's entry is interpreted where they are.
2. **Profile zone** `User.timeZone` (nullable IANA name). Serves API/MCP clients that send no zone and background work (Syncfy import mapping, which has no request).
3. **UTC**. Last resort for a user with neither. Responses never hide this: instants are returned as UTC ISO strings, so a client can see exactly what was stored.

*Recommendation:* add the profile field. Without it, an MCP assistant that omits `timeZone` silently gets UTC and Syncfy mapping has no zone at all, which reproduces this bug for the worker path. Cost: one nullable column, one validation (reuse `timeZoneSchema`), one profile control. The web fills it once, on the first session where it is null, from the device zone (shown and editable in Profile, never silently overwritten afterwards). Rejected: per-request header only (MCP has no headers; tool arguments are the parity-safe form); account-level zones (the card `billingTimeZone` already covers the one real case).

*Web precedence:* the web keeps using the device zone for entry, display and filters (native `Date`, no new dependency) and sends it explicitly. Making the profile zone win in the browser is an option requiring Intl-based conversion in the web; not recommended now.

*Zone changes:* stored instants never change. Changing the profile or travelling changes only how instants are displayed and which local day or month they fall in. Closed months in reports can legitimately shift for a user who moves zone; the zone used is part of the request, so a report is reproducible by sending the same `timeZone`.

### Local-to-UTC conversion

A new `apps/api/src/utils/zonedTime.ts` exposes `zonedLocalToUtc(local: {y,m,d,hh,mm}, timeZone)` and `localDayStartUtc(day, timeZone)`, extracted from the offset helpers in `accounts/utils/creditCardCycle.ts` (`zoneOffsetMs`, `zoneFields`). It uses `Intl.DateTimeFormat` only, no dependency. Credit-card code then imports it, giving the extraction a real second consumer.

DST rules, fixed and tested:

- **Gap** (nonexistent local time, e.g. 02:30 on a spring-forward day): resolve forward by the gap length (02:30 becomes 03:30 local). Same as JavaScript's `Date` and Temporal's `compatible`.
- **Overlap** (repeated local time on fall-back): the earlier occurrence.
- **Local noon** always exists in modern zones. A zone that skipped a whole civil day (Pacific/Apia, 2011-12-30) is the one exception: the nonexistent day resolves forward to the next valid noon.
- **Day length** is derived from the next day's start, so a local day is 23, 24 or 25 hours.

### Bare `YYYY-MM-DD` input

Under a datetime-only model a bare date has no time. Options:

| Option | Effect | Verdict |
|---|---|---|
| A. Reject on writes | Breaking for every existing `/v1` and MCP client and the REST docs example | Offer, not recommended |
| B. 12:00 local in effective zone | Deterministic; the stored instant lies inside the intended local day in the effective zone (and in every zone within about 12 hours of it); no DST gap risk | **Recommended** |
| C. 00:00 local | Can fall in a DST gap (several zones transition at midnight); any 1 hour shift in the viewer zone changes the day | Rejected |
| D. Current time of day | Non-deterministic, not retry-idempotent | Rejected |

The 12:00 is a documented input convention for clients that did not supply a time, not a claim about execution time; clients that care send a datetime. Tool descriptions and docs say so and recommend datetimes. The response always returns the stored full instant.

Filters follow: a bare `dateFrom` is the local day start; a bare `dateTo` is the next local day start used as an exclusive bound (this generalizes the existing UTC rule in `exclusiveDateRangeEnd`). Datetime bounds are unchanged (`dateFrom` inclusive, datetime `dateTo` exclusive). The same helper serves reports, summaries, `/v1`, MCP and the imported day search, so all surfaces stay at parity.

Report bucketing already takes `timeZone`; only its default changes from `UTC` to the effective zone. Credit-card periods stay in `billingTimeZone`. A transaction created with a bare date at noon local never crosses a day or month boundary in its own zone.

### Display

The web shows every transaction date as local date and time, and the detail and edit views show a subtle zone indicator (`GMT-6` or the zone abbreviation from `Intl.DateTimeFormat` `timeZoneName: "short"`). List rows show it only when the displayed zone differs from the user's profile zone, to keep rows compact. The edit picker already prefills from the stored instant.

### Syncfy mapping

Evidence in the repo: `dt_transaction` is a Unix timestamp read by `unixTimestampToDate` (seconds or milliseconds by magnitude); all 156 staging rows have it at exactly `12:00:00Z`, the 25 other payload fields hold no execution time (`dt_refresh` is the sync time, `extra` null) (archived `fix-transaction-date-display/design.md`); no document in `docs/integrations/syncfy.md` or the fixtures describes the field's semantics, and the unit tests use `1700000000` (2023-11-14T22:13:20Z), which is not a real payload sample. Production and other connectors were never inspected, and live Syncfy testing is unavailable, so the conclusion is: Syncfy supplies a calendar date encoded at noon UTC, which is evidence from one environment and not a documented guarantee.

Mapping, without inventing time and without a new field:

- Ingestion is unchanged: `ProviderImportedTransaction.transactionDate` keeps the provider's instant, the provider fact.
- A Syncfy-specific helper (`accounts/providers/syncfy/utils/`) `providerDateToInstant(raw: Date, timeZone)`: if `raw` is exactly `12:00:00.000Z`, it is a calendar date; return 12:00 local on `raw`'s UTC calendar date in `timeZone`. Otherwise return `raw` unchanged, so a payload that does carry a real time is never altered.
- Called where an imported row becomes a `Transaction` (`transactions/services/create.service.ts:171`), through the adapter contract (`FinancialProviderAdapter` gains one optional method, defaulting to identity), with the user's profile zone (the review request's `timeZone` if present). The noon detection lives only in the Syncfy provider module, not in generic transaction code and not in the web.
- The imported-row list shows the provider instant's UTC calendar date for noon rows and the full instant otherwise (display rule in the same Syncfy helper exposed in the API response is avoided; the web formats `transactionDate` as a date-time like any other and the noon row shows 6:00 AM at UTC-6). Owner decision point: if showing that is unacceptable for review rows, the API can return the mapped instant as a computed value, which still adds no stored field.
- Contract tests with committed fixtures: a Syncfy payload with `dt_transaction` = `1780574400` (2026-06-04T12:00:00Z) and one with a real time (`1780596000`, 2026-06-04T18:00:00Z). Assert normalization output, then mapped instants for UTC-6 (`2026-06-04T18:00:00Z`), UTC (`2026-06-04T12:00:00Z`), UTC+13 (`2026-06-03T23:00:00Z`) and `America/Los_Angeles` across a DST transition (2026-03-08, 12:00 local is `19:00Z`; 2026-03-07 is `20:00Z`), and that a real-time instant is unchanged in all zones.

The 12:00 for date-only provider rows is a convention; it is the one deliberately approximate time in the model and is documented as such in `docs/integrations/syncfy.md`. If the owner wants imports to carry no time at all, that is precisely the rejected date-only model, so it is not offered.

### Legacy data

Ambiguity: `Transaction.date` values that could mean "a date" cannot be distinguished from real instants by value alone.

| Population | Stored as | Distinguishable? |
|---|---|---|
| Bare-date writes via `/v1`/MCP/notification dates | `T00:00:00.000Z` | Only by value; a real web entry at exactly 00:00:00.000Z is possible but very rare |
| Syncfy-imported rows | `T12:00:00.000Z` | Yes, by link: `Transaction` has a `ProviderImportedTransaction` whose `transactionDate` equals `date` (this is what the web heuristic uses today) |
| Web-entered real instants | minute precision, seconds from prior value or 0 | Not by value; can coincide with midnight or noon UTC at UTC-zone users |
| Settlement, reversal, notification-derived | `new Date()` with milliseconds | Practically never exactly midnight or noon |

Options:

- **L1 (recommended default): no migration.** Old rows are read as the instants they hold. Date-correct for every row in UTC and positive zones up to the displayed instant; midnight rows show the previous evening at negative offsets, noon Syncfy rows show 6:00 AM at UTC-6. Deterministic, loses nothing, adds no layer, matches the pre-production policy of not carrying compatibility for incorrect-behavior test records. New and edited rows are correct.
- **L2: owner-approved scoped rewrite or reset.** First a read-only inspection (staging, then production) counting rows with `date` exactly at `T00:00:00.000Z` and linked noon rows, per user. The owner then approves one exact operation: either (a) a reset of those test rows (AGENTS.md allows it, owner approval and a documented scope required), or (b) an update that sets linked-noon rows and `T00:00:00.000Z` rows to 12:00 local in a stated zone for the stated users, in one database transaction with before/after fingerprints. (b) risks rewriting a genuine midnight entry and needs a stated zone for each user (hence a stated source for it), so (a) or leaving rows is safer. Backups follow the production-only backup rule.
- **L3: marker column (e.g. `dateOnly` or a provenance enum).** Would let old rows be displayed without a time, but it is the dual-semantics model the owner rejected; listed only for completeness with the cost that every query, report and API contract then handles two kinds of row. Not recommended.

No migration file, backfill script or runtime heuristic is part of the default plan. The web noon heuristic is deleted.

## Test strategy

Zone matrix **UTC-6** (`America/Mexico_City`, no DST), **UTC**, **UTC+13** (`Pacific/Auckland` in southern summer, `Pacific/Tongatapu`), plus DST transitions in `America/Los_Angeles` (2026-03-08 gap, 2026-11-01 overlap) and a southern one (`Australia/Sydney`, 2026-10-04):

- `zonedTime` unit tests: gap, overlap, noon, day length 23/25, Apia skipped day, invalid zone.
- Write services: bare date + zone matrix gives the exact expected instant; datetime inputs unchanged; resolution order (request > profile > UTC).
- Filters: bare `dateFrom`/`dateTo` local-day bounds for `/v1`, MCP and reports; a transaction at 23:30 local is in its day in every zone, and a month-end transaction lands in the right monthly bucket.
- Imported day search uses the zone, not server-local time.
- Syncfy contract tests as above, with committed fixtures under the provider's `tests/` folder.
- Web `dateTime.test.ts`: heuristic removal, display plus indicator, request value for create/edit; responsive/overflow check for the new profile control and the indicator (320, 375, desktop).
- Integration (testcontainers): `/v1` and MCP create with bare date and zones, read back and filter in two zones.
- Regression test that fails first: bare `2026-11-05` at `America/Mexico_City` is listed under November 5 and in the November bucket for `timeZone` Mexico City and UTC+13 viewers' day filters.

## Risks / Trade-offs

- Bare-date convention (12:00) is an input default, not data about the transaction. Mitigated by documentation, tool descriptions and by returning the full instant.
- A viewer in a zone 12 or more hours from the writer's zone sees an adjacent day; inherent to real instants and acceptable under the owner's model.
- Existing clients that relied on UTC days for filters change behavior; they can send datetimes.
- Importing with an unset profile zone falls back to UTC, which maps noon to noon UTC; the web fills the profile on first session to make that rare.

## Migration Plan

Additive migration for `User.timeZone` only. Deploy order: shared/API first (new optional fields are backward compatible), then web. Rollback: revert the PRs; the nullable column is harmless. Historical rows: per the L1/L2/L3 decision.
