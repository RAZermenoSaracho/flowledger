## Why

Fiat codes that Binance also lists (EUR, GBP, AUD) were classified as crypto and converted with Binance prices, for GBP and AUD with the frozen last price of a pair that no longer trades.

## What Changes

- A fiat code is always priced by the fiat source and listed once, as fiat.
- Stored rows are not changed.

## Capabilities

### Modified Capabilities

- `crypto-holding-prices`: which codes the Binance price feed serves.

## Impact

Currency list, exchange-rate lookup and every conversion built on it.
