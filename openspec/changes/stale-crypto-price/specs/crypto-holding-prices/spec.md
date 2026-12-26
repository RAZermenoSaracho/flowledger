## MODIFIED Requirements

### Requirement: Last known price, unavailable and unsupported

**Last known price:** If refreshing the price feed fails, the last successfully fetched prices held by the running server SHALL remain in use as the last known prices, with their original timestamp. They SHALL stay in use until a newer fetch replaces them. The time elapsed since that fetch SHALL NEVER invalidate them. A holding valued from the price feed SHALL report `marketQuote` (`provider: binance`, price, fetch time, `stale`), and SHALL be flagged stale when that price list is older than two minutes.

**No usable price:** If no price data exists in the running server, or the code has no USDT quotation, the holding SHALL fall back to a manual price when one exists. Otherwise it SHALL be missing, with reason `price_unavailable` or `unsupported`. A missing holding SHALL never be valued at zero.

**Existing conversions:** Because holdings reuse the existing price feed, the last known prices SHALL also serve every other crypto conversion (account balances in the preferred currency, reports, net worth, debts and rate suggestions) during a refresh failure, instead of failing. Fiat conversions SHALL keep their current behavior.

#### Scenario: Provider outage after an earlier fetch
- **WHEN** Binance is unreachable and the server last fetched prices successfully 20 minutes ago
- **THEN** the holding uses that price, shows that fetch time as its last update, and is flagged stale

#### Scenario: Outage with no prior data
- **WHEN** Binance is unreachable and the server has no earlier price data
- **THEN** a holding without a manual price is missing with reason `price_unavailable`, the account value is partial, and the request succeeds

#### Scenario: Other crypto conversions during an outage
- **WHEN** Binance is unreachable after an earlier successful fetch, and the user views account balances in their preferred currency
- **THEN** crypto accounts are converted at the last known prices instead of failing

#### Scenario: Unsupported token
- **WHEN** a user holds a token code that Binance doesn't quote against USDT
- **THEN** the holding is missing with reason `unsupported`, and the UI invites the user to set a manual price

#### Scenario: Fresh price
- **WHEN** the price list was fetched within the last two minutes
- **THEN** the holding is not flagged stale
