# Market data providers

Frankfurter and Binance are lightweight external clients — they don't implement `FinancialProviderAdapter` and aren't registered in `providerRegistry.ts`. Beyond listing supported currencies for display, together they back `getExchangeRate(from, to)` in `apps/api/src/modules/currencies/services/read.service.ts`, the single live currency-conversion function used throughout the app: transaction `exchangeRate`/`amountInPreferredCurrency` ([Transactions: Currency](../domains/transactions/README.md#currency)), account balance conversion, report currency conversion, and settlement currency conversion ([Reports](../domains/reports.md), [Debts and settlements](../domains/sharing/debts-and-settlements.md)).

| Provider | Module | Purpose | Cache TTL |
|---|---|---|---|
| **Frankfurter** | `apps/api/src/modules/currencies/providers/frankfurter/` | Fiat currency list (`GET .../currencies`); direct fiat→fiat rate lookup (`GET .../latest?from=&to=`) | 24 hours (list) / 5 minutes (rate, per currency pair) |
| **Binance** | `apps/api/src/modules/currencies/providers/binance/` | Crypto base asset list, derived from ticker symbols; USDT-quoted price per asset (`GET .../ticker/price`) | 1 hour (derived crypto list) / 1 minute (raw ticker prices, shared by both uses) |

`getExchangeRate()`'s bridging logic: if both currencies are fiat, the rate comes straight from Frankfurter. If either side is a crypto asset, each side's USD value is resolved independently (fiat via Frankfurter, crypto via its Binance USDT price — treating USDT/USD as 1) and the rate is `usdPerFrom / usdPerTo`. A crypto asset with no Binance quote makes `getExchangeRate()` throw `HttpError(502)` rather than silently degrading; only the currency *list* endpoints degrade gracefully (log and return `[]`) on upstream failure. Both list results and the `/rate` lookup are served to the frontend via `GET /currencies` and `GET /currencies/rate` (no auth required).

## Twelve Data

Twelve Data provides stock and ETF search and quotes for provider-linked holdings. It is optional: without `TWELVE_DATA_API_KEY`, security search is unavailable and quotes are never refreshed. Refresh triggers, the shared credit budget, failure handling, staleness, search and licensing are documented in [Holdings: provider-linked securities](../domains/accounts/holdings.md#provider-linked-securities-stock-and-etf); the related environment variables are in the [development guide](../development/README.md#environment-variables).
