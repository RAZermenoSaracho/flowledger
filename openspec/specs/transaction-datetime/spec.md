# transaction-datetime Specification

## Purpose
Defines how a transaction's execution date and time are entered, stored as a UTC instant, displayed, filtered, grouped, and reported consistently in the client's timezone.

## Requirements

### Requirement: Execution time is a UTC instant

`Transaction.date` SHALL hold the transaction's execution time as a UTC instant, and every transaction SHALL have one. Transaction create and update requests SHALL accept `date` as a UTC datetime, a datetime with an offset, or a bare `YYYY-MM-DD` date, and an optional IANA `timeZone`, on the web API, `/v1`, and MCP. An offset datetime SHALL be normalized to UTC. A bare date SHALL be converted to 12:00 local time on that date in the effective time zone. Update requests MAY omit `date`, and existing records SHALL be read as the UTC instants they hold.

#### Scenario: Web entry converted to UTC

- **WHEN** a user at UTC-6 saves November 5, 2026, 2:30 PM
- **THEN** the request sends `2026-11-05T20:30:00.000Z`
- **AND** `Transaction.date` stores that instant

#### Scenario: Date-only request

- **WHEN** a client with effective zone `America/Mexico_City` creates a transaction with `date` set to `2026-11-05`
- **THEN** `Transaction.date` stores `2026-11-05T18:00:00.000Z`

#### Scenario: Date-only request in UTC and positive offsets

- **WHEN** a client with effective zone `UTC` sends `2026-11-05`, or one with `Pacific/Tongatapu` sends `2026-11-05`
- **THEN** `Transaction.date` stores `2026-11-05T12:00:00.000Z` and `2026-11-04T23:00:00.000Z` respectively

#### Scenario: Offset datetime normalized

- **WHEN** a client creates or updates a transaction with `date` set to `2026-11-05T14:30:00-06:00`
- **THEN** `Transaction.date` stores `2026-11-05T20:30:00.000Z`

#### Scenario: Update omits the date

- **WHEN** a client updates a transaction stored as `2026-05-31T21:33:15.979Z` without sending `date`
- **THEN** the stored value is unchanged

### Requirement: One date-and-time field

The transaction create and edit forms SHALL provide one field for both date and time, in the device's timezone. A new transaction SHALL default to the current date and time.

#### Scenario: New transaction default

- **WHEN** a user opens the create form at 3:33 PM on November 5, 2026 local time
- **THEN** the field contains November 5, 2026, 3:33 PM

### Requirement: Date and time edit independently

The edit form SHALL prefill the date and time shown by the display views. Changing only the date SHALL keep the local time of day, and changing only the time SHALL keep the local date. Precision below one minute SHALL be kept.

#### Scenario: Prefill

- **WHEN** a transaction stored as `2026-05-31T21:33:15.979Z` is opened for editing at UTC-6
- **THEN** the field contains May 31, 2026, 3:33 PM

#### Scenario: Only the date changes

- **WHEN** the user at UTC-6 changes that field to June 2, 2026, 3:33 PM and saves
- **THEN** the request sends `2026-06-02T21:33:15.979Z`

#### Scenario: Only the time changes

- **WHEN** the user at UTC-6 changes that field to May 31, 2026, 4:45 PM and saves
- **THEN** the request sends `2026-05-31T22:45:15.979Z`

#### Scenario: Date change across DST keeps local time

- **WHEN** a user in `America/Los_Angeles` changes a transaction from March 7, 2026, 9:00 AM to March 9, 2026, 9:00 AM
- **THEN** the request sends `2026-03-09T16:00:00.000Z`

### Requirement: Unrelated edits preserve the timestamp

Saving the edit form SHALL NOT send `date` when the field matches its prefilled value.

#### Scenario: Only the notes change

- **WHEN** the user changes only the notes on a transaction stored as `2026-05-31T21:33:15.979Z` and saves
- **THEN** the update request omits `date`
- **AND** the stored value remains `2026-05-31T21:33:15.979Z`

#### Scenario: Field changed and restored

- **WHEN** the user changes the field, restores the prefilled value, and saves
- **THEN** the update request omits `date`

### Requirement: Local date and time display

The transaction list, detail, and group views SHALL display `Transaction.date` as date and time in the effective zone, with no exception for provider-imported or midnight or noon values. The displayed date and time and the date-time input SHALL show a subtle timezone indicator. New transactions SHALL default to the current local date and time. Other timestamps formatted by the same helper (settlement and reversal times) SHALL use the same effective zone.

#### Scenario: Negative offset

- **WHEN** a transaction stored as `2026-11-06T03:00:00.000Z` is viewed at UTC-6
- **THEN** it displays as November 5, 2026, 9:00 PM

#### Scenario: Positive offset

- **WHEN** the same transaction is viewed at UTC+14
- **THEN** it displays as November 6, 2026, 5:00 PM

#### Scenario: Existing UTC-midnight record

- **WHEN** a transaction stored as `2026-11-05T00:00:00.000Z` is viewed at UTC-6
- **THEN** it displays as November 4, 2026, 6:00 PM
- **AND** its stored value is unchanged

#### Scenario: Zone indicator

- **WHEN** a user at UTC-6 opens the detail view of a transaction
- **THEN** the displayed date and time are followed by a short zone label such as `GMT-6`

### Requirement: Web date filters use local boundaries

Date filters in the web transaction search, imported-transaction search, other list searches, and Reports SHALL accept a local calendar day, with an optional local time to the minute. A value without a time (`YYYY-MM-DD`) SHALL cover whole local days: a lower bound starts at the start of its local day, and an upper bound includes that whole day. A value with a time (`YYYY-MM-DDTHH:mm`) SHALL be converted to a UTC instant: a lower bound is inclusive from that minute, and an upper bound is inclusive of its displayed minute, meaning everything before the start of the following minute, whatever the stored seconds. Compiled ranges SHALL be half-open `[start, end)` in UTC. This SHALL apply to every date-typed filter field, including `date`, `createdAt`, `updatedAt`, and imported `transactionDate`.

#### Scenario: Selected day at UTC+14

- **WHEN** a user in `Pacific/Kiritimati` filters from November 5 through November 5, 2026, with no times
- **THEN** the query uses `>= 2026-11-04T10:00:00.000Z` and `< 2026-11-05T10:00:00.000Z`

#### Scenario: Evening transaction in a negative offset

- **WHEN** a user at UTC-6 filters on November 5, 2026, with no times, and a transaction is stored as `2026-11-06T02:00:00.000Z`
- **THEN** the transaction is included

#### Scenario: Short DST day

- **WHEN** a user in `America/Los_Angeles` filters on March 8, 2026, with no times
- **THEN** the query uses `>= 2026-03-08T08:00:00.000Z` and `< 2026-03-09T07:00:00.000Z`

#### Scenario: Long DST day

- **WHEN** a user in `America/Los_Angeles` filters on November 1, 2026, with no times
- **THEN** the query uses `>= 2026-11-01T07:00:00.000Z` and `< 2026-11-02T08:00:00.000Z`

#### Scenario: Inclusive upper minute

- **WHEN** a user at UTC-6 filters "at most" November 5, 2026, 2:30 PM
- **THEN** the query uses `< 2026-11-05T20:31:00.000Z`
- **AND** a transaction stored as `2026-11-05T20:30:45.000Z` is included and one stored as `2026-11-05T20:31:00.000Z` is not

#### Scenario: Lower minute

- **WHEN** a user at UTC-6 filters "at least" November 5, 2026, 2:30 PM
- **THEN** the query uses `>= 2026-11-05T20:30:00.000Z`

#### Scenario: Range with times

- **WHEN** a user filters between November 5, 2026, 9:00 AM and November 5, 2026, 5:00 PM at UTC-6
- **THEN** the query uses `>= 2026-11-05T15:00:00.000Z` and `< 2026-11-05T23:01:00.000Z`

#### Scenario: Mixed day and time bounds

- **WHEN** a user at UTC-6 filters between November 5, 2026 with no time and November 6, 2026, 8:00 AM
- **THEN** the query uses `>= 2026-11-05T06:00:00.000Z` and `< 2026-11-06T14:01:00.000Z`

### Requirement: Date filter input keeps day-only intent

The date filter control SHALL be one always-visible `datetime-local` input in the device's locale (the same date, hour, minute, and AM or PM segments as the transaction form), with no separate time input, no checkbox, and no toggle. While the value is empty and the field has focus, it SHALL show a local draft of today at a default time (`00:00` for a lower bound, `23:59` for an upper bound), and SHALL emit nothing until the user changes it; blurring without a change SHALL clear the draft. A user change SHALL emit the full value, so choosing or typing only a date yields that date at the default time, which covers the whole day under the inclusive-minute rule, and a time the user changes SHALL be kept. A bare `YYYY-MM-DD` value (an older saved filter) SHALL display at the default time and keep its whole-day meaning. An incomplete entry (Chrome reports `""` for a partly filled field and fires no event while typing), or a year that is not four digits, SHALL leave the filter unapplied and SHALL show a visible "Incomplete or invalid, not applied" message on change and on blur, and SHALL NOT throw.

#### Scenario: Date without changing the time

- **WHEN** a user focuses an empty lower bound and chooses only November 5, 2026
- **THEN** the value is November 5, 2026 at 00:00 and the filter covers that whole local day

#### Scenario: Upper bound default time

- **WHEN** a user focuses an empty upper bound and chooses only November 5, 2026
- **THEN** the field shows 11:59 PM and the filter still covers the whole day

#### Scenario: User-chosen time is kept

- **WHEN** a user then changes the time to 2:30 PM
- **THEN** the value keeps 2:30 PM and the bound is inclusive of that minute

#### Scenario: Tabbing through

- **WHEN** a user focuses or tabs through an empty filter field
- **THEN** no filter value is emitted and the draft disappears on blur

#### Scenario: Saved bare date

- **WHEN** a filter holds the bare date `2026-11-05`
- **THEN** the field shows it at the default time and the filter sends the same instants as before

#### Scenario: Partly filled field

- **WHEN** a user types a date but leaves the time of the field blank, and leaves the field
- **THEN** the filter is not applied and "Incomplete or invalid, not applied" is shown

### Requirement: Reports filters collapse on small screens

Below `lg`, the Reports page SHALL collapse its filters behind a Filters button, closed by default, that expands and collapses From, To, Groups, Categories, Currency, and Net or Gross. From `lg`, the page SHALL show them as one always-visible bar with no Filters button. Collapsing SHALL NOT clear any selected filter or entered value. The controls SHALL stack responsively (one column on phones, two from `md`, a single horizontal row of four from `xl`).

#### Scenario: Collapsed by default on a phone

- **WHEN** the Reports page opens at 390 px
- **THEN** a Filters button is visible, and the filter controls are hidden until it is pressed

#### Scenario: Controls present on a phone

- **WHEN** a user presses the Filters button at 360 px
- **THEN** From, To, Groups, Categories, Currency, and Net or Gross are all visible

#### Scenario: Always visible on desktop

- **WHEN** the Reports page opens at 1440 px
- **THEN** every control is visible and there is no Filters button

#### Scenario: Values survive collapsing

- **WHEN** a user enters a date, collapses the filters, and expands them again
- **THEN** the entered value and report results are unchanged

#### Scenario: Active filters while collapsed

- **WHEN** filters are active and the controls are collapsed
- **THEN** the button indicates that filters are active

### Requirement: Date filter chips show local date and time

A filter chip for a date condition SHALL show the value in the device's locale: the date alone for a day-only value, and the date with hour, minute, and AM or PM for a value with a time. Raw `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` text SHALL NOT be shown.

#### Scenario: Chip with time

- **WHEN** a user in an en-US locale applies "at most" November 5, 2026, 2:30 PM
- **THEN** the chip reads "Date is at most 11/5/2026, 2:30 PM" (field label from the page)

#### Scenario: Chip without time

- **WHEN** the value is `2026-11-05`
- **THEN** the chip shows the date only

### Requirement: Reports date filters accept date and time

The Reports From and To filters SHALL use the same single-field input and local-to-UTC rules as list filters. `dateFrom` SHALL be inclusive and `dateTo` SHALL be sent as an exclusive instant, so a To of 2:30 PM includes transactions through 2:30:59.999 PM. Grouping, calculations, and API acceptance of bare dates SHALL be unchanged.

#### Scenario: Reports upper bound with time

- **WHEN** a user at UTC-6 sets To to November 5, 2026, 2:30 PM
- **THEN** the report request sends `dateTo` of `2026-11-05T20:31:00.000Z`

#### Scenario: Reports day only

- **WHEN** a user at UTC-6 sets From and To to November 5, 2026 with no times
- **THEN** the request sends `dateFrom` of `2026-11-05T06:00:00.000Z` and `dateTo` of `2026-11-06T06:00:00.000Z`

### Requirement: Report API date range semantics

Report and transaction-search APIs SHALL include `dateFrom` and exclude a datetime `dateTo`. A bare date SHALL mean a local calendar day in the effective time zone, so a bare `dateFrom` starts at the start of that local day and a bare `dateTo` includes that whole local day.

#### Scenario: Datetime upper bound

- **WHEN** a report is requested with `dateTo` of `2026-11-06T06:00:00.000Z`
- **THEN** a transaction at exactly that instant is excluded

#### Scenario: Bare upper bound

- **WHEN** a report is requested with `dateTo` of `2026-11-05` and effective zone `America/Mexico_City`
- **THEN** a transaction at `2026-11-06T05:59:59.999Z` is included
- **AND** a transaction at `2026-11-06T06:00:00.000Z` is excluded

#### Scenario: Bare bound without a zone

- **WHEN** a client with no request zone and no profile zone sends bare `dateTo` `2026-11-05`
- **THEN** a transaction at `2026-11-05T23:59:59.999Z` is included and one at `2026-11-06T00:00:00.000Z` is excluded

#### Scenario: Short DST day

- **WHEN** a client with effective zone `America/Los_Angeles` sends bare `dateFrom` and `dateTo` of `2026-03-08`
- **THEN** the range is `>= 2026-03-08T08:00:00.000Z` and `< 2026-03-09T07:00:00.000Z`

### Requirement: Reports and grouping use the client timezone

Monthly cashflow reports SHALL accept an optional IANA `timeZone`, defaulting to the effective time zone, and SHALL bucket each transaction by its calendar month in that zone. Invalid timezones SHALL be rejected. The web app SHALL send its effective zone (profile zone when set, else device), and transaction-page month grouping SHALL use the month of the displayed date. Credit-card statement periods SHALL keep using the account's `billingTimeZone`.

#### Scenario: Negative offset at a month boundary

- **WHEN** a cashflow report with `timeZone` of `America/Mexico_City` includes a transaction at `2026-06-01T03:00:00.000Z`
- **THEN** the transaction counts under `2026-05`

#### Scenario: Positive offset at a month boundary

- **WHEN** a cashflow report with `timeZone` of `Australia/Sydney` includes a transaction at `2026-05-31T15:00:00.000Z`
- **THEN** the transaction counts under `2026-06`

#### Scenario: No request timezone uses the profile

- **WHEN** an API client without `timeZone` and a profile zone of `America/Mexico_City` requests a cashflow report including a transaction at `2026-06-01T03:00:00.000Z`
- **THEN** the transaction counts under `2026-05`

#### Scenario: No timezone supplied

- **WHEN** an API client with neither a request nor a profile zone requests a cashflow report including a transaction at `2026-06-01T03:00:00.000Z`
- **THEN** the transaction counts under `2026-06`

#### Scenario: Invalid timezone

- **WHEN** a report is requested with `timeZone` of `Not/AZone`
- **THEN** the request is rejected with a validation error

#### Scenario: Web month grouping

- **WHEN** a transaction at `2026-06-01T03:00:00.000Z` is grouped by month on the transactions page at UTC-6
- **THEN** it appears under `2026-05`

### Requirement: Effective time zone

Every server-side conversion between a local date or time and a UTC instant SHALL use one effective time zone: the request's `timeZone` when present, otherwise the user's profile `timeZone`, otherwise `UTC`. The profile `timeZone` SHALL be an optional IANA name, settable through the web profile, `/v1`, and MCP preferences. The web SHALL initialize it from the browser zone through a dedicated endpoint (`PUT /users/me/default-time-zone`) that the server applies only while the stored zone is null, so a set value is never overwritten by initialization. The web SHALL use the profile zone when set, otherwise the browser zone, and send it as the request `timeZone`. Changing it SHALL NOT change any stored instant.

#### Scenario: Request zone wins

- **WHEN** a client with profile zone `UTC` creates a transaction with bare `2026-11-05` and `timeZone` `America/Mexico_City`
- **THEN** the stored instant is `2026-11-05T18:00:00.000Z`

#### Scenario: Profile zone used

- **WHEN** a client with profile zone `America/Mexico_City` sends bare `2026-11-05` without `timeZone`
- **THEN** the stored instant is `2026-11-05T18:00:00.000Z`

#### Scenario: Invalid profile zone

- **WHEN** a user sets the profile `timeZone` to `Not/AZone`
- **THEN** the request is rejected with a validation error

#### Scenario: Zone change keeps instants

- **WHEN** a user changes the profile zone from `UTC` to `Pacific/Tongatapu`
- **THEN** every transaction's stored `date` is unchanged

### Requirement: Local-to-UTC conversion across DST

Local-to-UTC conversion SHALL resolve a nonexistent local time forward by the gap length, a repeated local time to its earlier occurrence, and SHALL compute a local day as the interval between consecutive local midnights, so a day is 23, 24, or 25 hours long.

#### Scenario: Spring-forward gap

- **WHEN** a datetime of local 02:30 on `2026-03-08` in `America/Los_Angeles` is converted
- **THEN** the result is `2026-03-08T10:30:00.000Z`

#### Scenario: Fall-back overlap

- **WHEN** a datetime of local 01:30 on `2026-11-01` in `America/Los_Angeles` is converted
- **THEN** the result is `2026-11-01T08:30:00.000Z`

### Requirement: Provider dates map to a local instant

When a provider payload is date-only, the importing user's transaction SHALL be stored at 12:00 local on that calendar date in the effective time zone (profile zone, else UTC). For Syncfy, a payload is date-only when `dt_transaction` is a Unix-seconds value at exactly `12:00:00Z` and no other time-of-day field is present. Any other payload SHALL be stored at its provider instant unchanged. `ProviderImportedTransaction.transactionDate` SHALL keep the provider's value. The mapping SHALL live in the provider module and SHALL NOT add a stored field.

#### Scenario: Date-only payload at UTC-6

- **WHEN** a pending Syncfy row with `dt_transaction` `1780574400` is imported for a user in `America/Mexico_City`
- **THEN** the transaction stores `2026-06-04T18:00:00.000Z`

#### Scenario: Date-only payload at UTC+13

- **WHEN** the same row is imported for a user in `Pacific/Tongatapu`
- **THEN** the transaction stores `2026-06-03T23:00:00.000Z`, which displays as June 4

#### Scenario: Genuine timestamp

- **WHEN** a Syncfy row with `dt_transaction` `1780596000` (`18:00:00Z`) is imported in any zone
- **THEN** the transaction stores `2026-06-04T18:00:00.000Z`

#### Scenario: Noon in milliseconds is not date-only

- **WHEN** a Syncfy row carries a noon instant as a millisecond timestamp
- **THEN** the transaction stores that instant unchanged
