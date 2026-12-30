# crypto-price-outage Specification

## Purpose
What transactions and totals do when a price is missing or outdated: saves are never blocked, no value is invented, and partial or outdated figures say so.

## Requirements

### Requirement: A missing price never blocks a save and is never invented

A transaction SHALL be saved with an empty exchange rate and preferred-currency value when there is no current price for them (missing, or a crypto price more than two minutes old). The value SHALL NEVER be zero or an old price, and SHALL NOT be filled in later by the system. A rate lookup without a current price SHALL be refused with a 502 `Price unavailable for <code>`.

#### Scenario: Price source down
- **WHEN** the price list is outdated and a BTC expense is saved by a user whose preferred currency is USD
- **THEN** the expense is stored with no USD value, shown as "Price unavailable"

#### Scenario: No conversion
- **WHEN** the price list is outdated and a user whose preferred currency is BTC saves a BTC expense
- **THEN** the expense is stored with its value

### Requirement: A value can be entered by hand

The user SHALL be able to set a transaction's preferred-currency value by hand, and the system SHALL derive the rate from it. Totals that leave out empty values SHALL say they are partial and name the currencies.

#### Scenario: Resolving an empty value
- **WHEN** the user enters 55.50 as the value of a transaction with no value
- **THEN** it is stored with that value and is counted in the transaction summary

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
