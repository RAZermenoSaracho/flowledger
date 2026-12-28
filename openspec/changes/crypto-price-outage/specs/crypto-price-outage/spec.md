## ADDED Requirements

### Requirement: An outdated crypto price is never stored

A save or rate lookup that needs a crypto price SHALL be refused with a 502 `Price unavailable for <code>` when the price list is outdated (more than two minutes old) or has no traded pair for the coin. A save that needs no such price SHALL work.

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
- **THEN** they use the last price, say it is not current and say when it was fetched

#### Scenario: Holding converted with an outdated rate
- **WHEN** a holding quoted or manually priced in USDT is valued in an account whose currency's price is outdated
- **THEN** the holding says it is not current and when that rate was fetched, also when the report currency is the account currency

### Requirement: The last successful price update is stored and shown

The system SHALL show when the oldest price or exchange rate behind a converted figure was fetched. It SHALL store each used crypto price with its fetch time, and SHALL use the stored one only when no price list could be loaded. A stored price keeps its own fetch time: under two minutes old it counts as current, older it is marked as not current and SHALL NOT be saved into a transaction. Storing a price SHALL NEVER fail a read.

#### Scenario: Restart during an outage
- **WHEN** the server restarts while the price source is down and a coin priced more than two minutes before is shown
- **THEN** its stored price is shown with its original time, marked as not current

#### Scenario: Never priced
- **WHEN** no price was ever stored for a coin and the source is down
- **THEN** its value is shown as "Price unavailable" and left out of totals that say so

#### Scenario: Outdated account total
- **WHEN** any holding behind an account total is valued from an outdated quote or rate
- **THEN** the total states the oldest such time, and states none when all of it is current
