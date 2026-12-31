# transaction-value-currency Specification

## Purpose
Record the currency of a stored transaction value, so it is never read in another currency, and say when that currency is unknown.

## Requirements

### Requirement: A stored value names its currency
Every save that writes `amountInPreferredCurrency` SHALL also write `valueCurrency`. A value without it SHALL be presented as of unknown currency and SHALL NOT be assumed to be in the preferred currency. Existing rows SHALL NOT be changed by the migration.

#### Scenario: Preference change does not relabel
- **WHEN** a value saved in MXN is shown after the preference changes to EUR
- **THEN** it is labelled MXN

#### Scenario: Unknown currency
- **WHEN** a transaction has a value and no `valueCurrency`
- **THEN** the API returns `valueCurrency: null` and the web says the currency is unknown

### Requirement: An edit never applies another currency's rate
On an amount-only edit the value SHALL stay in its own currency at its own rate, except that it SHALL be the new amount when the preferred currency is the transaction's own. A record without a value otherwise stays without one.

#### Scenario: Preference now equals the transaction currency
- **WHEN** USD 100 valued in MXN is edited to 110 with USD preferred
- **THEN** the value is 110 USD

### Requirement: Readers compare values in the preferred currency
The summary, filters and sorting by value SHALL convert each stored currency into the preferred one (USD without one), using the original amount for values of unknown currency. The summary SHALL sum per currency and convert once, set `estimated` when it converted, and leave out with `partial` what has no rate.

#### Scenario: Mixed currencies
- **WHEN** a summary covers values in MXN and USD with EUR preferred
- **THEN** totals are in EUR with `estimated: true`
