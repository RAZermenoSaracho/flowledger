## ADDED Requirements

### Requirement: Fiat codes never use a Binance price

A code that is USD or listed by the fiat rate source SHALL be converted with that source and listed once, as fiat, even when Binance also has a pair for it. When the fiat list cannot be refreshed, the last known list SHALL decide, and if none was ever loaded, a built-in copy of the fiat source's codes. Fiat source requests SHALL time out, and a failed list refresh SHALL NOT be retried immediately.

#### Scenario: Fiat code that Binance also lists
- **WHEN** a GBP amount is converted to USD
- **THEN** the fiat source's rate is used and the currency list shows GBP once, as fiat

#### Scenario: Fiat list unavailable
- **WHEN** the fiat source is unreachable and EUR is converted
- **THEN** the conversion fails instead of using a Binance price, and BTC to USDT still converts
