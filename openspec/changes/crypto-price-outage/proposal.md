## Why

While the crypto price source cannot be reached, the last price list is reused with no age limit, so a transaction stores an old exchange rate and balances and totals show one without saying so (#292). The source also keeps returning a frozen last price for pairs it no longer trades (263 codes, among them XMR, DAI and MATIC).

## What Changes

- Only traded pairs are loaded. A coin that is no longer traded has no price.
- A transaction is always saved; without a current price its rate and preferred-currency value are empty, never zero or old. The value can be entered by hand, and the transaction summary says when it leaves records out.
- A rate lookup without a current price answers `502 Price unavailable for <code>`.
- Accounts, debts, group summaries, reports and the financial overview keep showing an outdated price, say it is not current and when it was fetched; an amount with no rate is left out and the total is marked partial, instead of the whole request failing.
- A holding with no price shows "Price unavailable" and asks to switch to manual pricing.
- The last successful Binance price of each used code is stored in the existing `SecurityQuote` cache, so it survives a restart.

One migration makes `Transaction.exchangeRate` and `amountInPreferredCurrency` nullable. Code cannot be rolled back once an empty row exists. Existing stored rates are not corrected: their source and time were never stored.

## Capabilities

### New Capabilities

- `crypto-price-outage`: behavior of stored and shown conversions while a price is outdated or missing.

## Impact

`GET /accounts`, `/debts`, `/groups/:id`, `/reports/*` (web, `/v1`, MCP) gain fields; a converted amount can now be `null`, as can a transaction's `exchangeRate` and `amountInPreferredCurrency`. `GET /currencies/rate` and `get_exchange_rate` fail while the price is outdated.
