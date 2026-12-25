## ADDED Requirements

### Requirement: Fiat codes and delisted pairs never use a Binance price

A code that is USD or listed by the fiat rate source SHALL be converted with that source and listed once, as fiat, even when Binance also has a pair for it. While the fiat list is unavailable, every ISO 4217 code SHALL count as fiat. Binance prices SHALL come only from pairs that are currently traded; a code with no such pair has no price.

#### Scenario: Fiat code that Binance also lists
- **WHEN** a GBP amount is converted to USD
- **THEN** the fiat source's rate is used and the currency list shows GBP once, as fiat

#### Scenario: Fiat list unavailable
- **WHEN** the fiat source is unreachable and EUR is converted
- **THEN** the conversion fails instead of using a Binance price, and BTC to USDT still converts

#### Scenario: Pair no longer traded
- **WHEN** a holding's only Binance pair is no longer traded
- **THEN** the holding has no market price, as for any code Binance does not quote
