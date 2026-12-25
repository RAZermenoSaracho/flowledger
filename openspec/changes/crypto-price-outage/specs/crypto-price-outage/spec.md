## ADDED Requirements

### Requirement: An outdated crypto price is never stored

A save or rate lookup that needs a crypto price SHALL be refused with a 502 and a message naming the coin when the price list is outdated (more than two minutes old) or has no traded pair for the coin. A save that needs no such price SHALL work.

#### Scenario: Price source down
- **WHEN** the price list is outdated and a BTC expense is saved by a user whose preferred currency is USD
- **THEN** the request is refused and nothing is stored

#### Scenario: No conversion
- **WHEN** the price list is outdated and a user whose preferred currency is BTC saves a BTC expense
- **THEN** the expense is stored

### Requirement: Shown conversions say when they are outdated or incomplete

A figure converted with an outdated price SHALL say so. An amount with no rate SHALL be shown as unavailable and left out of totals, which SHALL be marked partial with the excluded currencies; the request SHALL NOT fail. A pair that is no longer traded SHALL have no rate.

#### Scenario: Coin no longer traded
- **WHEN** a user with a USD preference lists accounts and one holds XMR
- **THEN** every account is listed, the XMR account's USD value is unavailable, and totals that would include it are partial and name XMR

#### Scenario: Price source down
- **WHEN** balances, debts, a group summary or a report are read while the price list is outdated
- **THEN** they use the last price and say it is outdated

### Requirement: A notification is not lost to a price outage

A notification run whose transaction needs an unavailable price SHALL create nothing and return to the queue with the reason, be retried no sooner than 5 minutes later, and fail with the reason once 24 hours have passed since receipt. A coin with no traded pair SHALL fail at once.

#### Scenario: Price returns
- **WHEN** a queued run is retried after the price source is back
- **THEN** exactly one transaction is created and the run completes
