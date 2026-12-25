## Why

While the crypto price source cannot be reached, the last price list is reused with no age limit, so a transaction stores an old exchange rate and balances and totals show one without saying so (#292). The source also keeps returning a frozen last price for pairs it no longer trades (263 codes, among them XMR, DAI and MATIC).

## What Changes

- Only traded pairs are loaded. A coin that is no longer traded has no price: its value is unavailable. Showing the last price marked outdated was rejected: its age is unknown and can be years, so a total that includes it is wrong by an unknown amount, while a total that leaves it out and names it is correct for what it covers.
- A save or rate lookup that needs an outdated or missing crypto price is refused with a 502. Saves that need no conversion are unaffected.
- Accounts, debts, group summaries, reports and the financial overview keep showing an outdated price and say so; an amount with no rate is left out and the total is marked partial, instead of the whole request failing.
- A notification run that needs an unavailable price goes back to the queue and is retried every 5 minutes for 24 hours after receipt, then fails.

No database change. Existing stored rates are not corrected: their source and time were never stored.

## Capabilities

### New Capabilities

- `crypto-price-outage`: behavior of stored and shown conversions while a crypto price is outdated or missing.

## Impact

`GET /accounts`, `/debts`, `/groups/:id`, `/reports/*` (web, `/v1`, MCP) gain fields; a converted amount can now be `null`. `GET /currencies/rate` and `get_exchange_rate` fail while the price is outdated.
