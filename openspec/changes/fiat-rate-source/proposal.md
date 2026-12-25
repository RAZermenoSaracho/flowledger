## Why

Fiat codes that Binance also lists (EUR, GBP, AUD) were classified as crypto and converted with Binance prices, and pairs that no longer trade (GBPUSDT, AUDUSDT and many coins) still supplied their frozen last price.

## What Changes

- A fiat code is always priced by the fiat source and listed once, as fiat.
- Only Binance pairs that still trade supply prices.
- Stored rows are not changed.

## Capabilities

### Modified Capabilities

- `crypto-holding-prices`: which codes and pairs the Binance price feed serves.

## Impact

Currency list, exchange-rate lookup and every conversion built on it. A coin without a traded pair has no price.
