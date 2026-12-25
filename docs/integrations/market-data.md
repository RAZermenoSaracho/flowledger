# Market data providers

Frankfurter and Binance are lightweight external clients — they don't implement `FinancialProviderAdapter` and aren't registered in `providerRegistry.ts`. Beyond listing supported currencies for display, together they back `getExchangeRate(from, to)` in `apps/api/src/modules/currencies/services/read.service.ts`, the single live currency-conversion function used throughout the app: transaction `exchangeRate`/`amountInPreferredCurrency` ([Transactions: Currency](../domains/transactions/README.md#currency)), account balance conversion, report currency conversion, and settlement currency conversion ([Reports](../domains/reports.md), [Debts and settlements](../domains/sharing/debts-and-settlements.md)).

| Provider | Module | Purpose | Cache TTL |
|---|---|---|---|
| **Frankfurter** | `apps/api/src/modules/currencies/providers/frankfurter/` | Fiat currency list (`GET .../currencies`); direct fiat→fiat rate lookup (`GET .../latest?from=&to=`) | 24 hours (list) / 5 minutes (rate, per currency pair) |
| **Binance** | `apps/api/src/modules/currencies/providers/binance/` | Crypto base asset list, derived from ticker symbols; USDT-quoted price per asset (`GET .../ticker/price?symbolStatus=TRADING`) | 1 hour (derived crypto list) / 1 minute (raw ticker prices, shared by both uses) |

`getExchangeRate()`'s bridging logic: a code is fiat when it is USD or in Frankfurter's list, and fiat wins even if Binance also lists it (EUR, GBP, AUD), so it is never priced by Binance and `GET /currencies` lists it once, as fiat. When a list refresh fails, the last known list is used even if expired, and if none was ever loaded a built-in copy of Frankfurter's codes is; those codes then fail instead of using a Binance price, while other codes, including currencies only Binance prices (such as ARS), keep working. Frankfurter requests time out after 5 seconds, and a failed list refresh is not retried for a minute. If both currencies are fiat, the rate comes straight from Frankfurter. If either side is a crypto asset, each side's USD value is resolved independently (fiat via Frankfurter, crypto via its Binance USDT price — treating USDT/USD as 1) and the rate is `usdPerFrom / usdPerTo`. Only pairs Binance still trades are loaded: a halted pair keeps a frozen last price, so such a coin has no quote, and it is not in the currency list (the transaction search filter still offers the currencies of the user's own accounts).

A coin that is no longer traded can still be held, but a new transaction in it cannot be saved when a conversion to another preferred currency is needed. For the same reason a settlement request for a debt in it cannot be approved when either person prefers another currency; the creditor can use "Settle directly", which records no transactions.

### Outdated and missing prices

`getExchangeRate()` serves what is stored or suggested for storing: it throws a 502 when a needed crypto price is outdated (list older than two minutes, because refreshing fails) or not published. Conversions that need no crypto price still work.

Figures that are only shown use `getDisplayRate()` through `createDisplayConverter()` (accounts, debts, group summaries, reports, financial overview): an outdated price is used and marked (`stale_prices`, or `rateStatus: "outdated"` on a row); with no rate the amount is `null` (`rateStatus: "unavailable"`) and left out of totals, which say `partial` with the `excluded` currencies and `rates_missing`. The request does not fail. Holdings convert the USDT crypto quote with the same outdated rate (the quote is already marked); other holding conversions need a current rate and otherwise count as missing. Both list results and the `/rate` lookup are served to the frontend via `GET /currencies` and `GET /currencies/rate` (no auth required).

## Twelve Data

Twelve Data provides stock and ETF search and quotes for provider-linked holdings. It is optional: without `TWELVE_DATA_API_KEY`, security search is unavailable and quotes are never refreshed. Refresh triggers, the shared credit budget, failure handling, staleness, search and licensing are documented in [Holdings: provider-linked securities](../domains/accounts/holdings.md#provider-linked-securities-stock-and-etf); the related environment variables are in the [development guide](../development/README.md#environment-variables).
