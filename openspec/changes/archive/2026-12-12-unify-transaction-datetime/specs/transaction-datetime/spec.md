# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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

## REMOVED Requirements

### Requirement: Provider dates show no invented time

**Reason**: the unified model gives every transaction a real date and time. The web noon heuristic is replaced by the import-time mapping above.

**Migration**: existing linked noon rows are read as the instants they hold, or are handled by the owner-approved operation chosen for legacy data.
