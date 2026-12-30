# Reports

Located: `apps/api/src/modules/reports/services/read.service.ts`, `reports/utils/reportCurrency.ts`, `reports/utils/categoryChartRows.ts`, and `transactions/utils/transactionCalculations.ts`.

## Report currency

Each report resolves a single `targetCurrency` (`resolveReportCurrency()`): the caller's explicit `filters.currency`, or else the user's `preferredCurrency` (falling back to `"USD"`). Transactions are stored (and, for the summary/category reports, grouped by Prisma `groupBy`) per their own `executionCurrency`; each currency's subtotal is then converted to `targetCurrency` at the live exchange rate and summed (`collapseCurrencySums()` / `sumCurrencyRows()` in `read.service.ts`; the cashflow report converts row by row). Every report response includes the resolved `currency` alongside its figures.

A transaction applied to an account held in `targetCurrency` is not converted: the figure counts its stored applied amount (`accountAmount`; `destinationAmount` for a transfer into a card), which is what actually moved and includes any fee. `chargedAmount.service.ts` shares this rule with the summary, category, cashflow, card credits, budgets, savings rate and group summary. A row without an applied amount is converted as above. The transaction keeps its original amount and currency. Deleting an account unlinks its rows but stores its currency on them (`deletedAccountCurrency`), so the same applied amount keeps counting. Accounts deleted before that was stored are not backfilled: their amounts are converted from `amount` at current rates, and the summary, category, cashflow and savings-rate responses, the personal category budgets and the group summary add `deleted_account_currency_unknown` to `disclosures` when a stored applied amount shows the row was in another currency than the one it was entered in. A row entered in the figure's own currency is exact and is not disclosed. The [transaction list summary](transactions/README.md) is different: it still uses the value stored when the row was entered.

## Summary

- `totalGrossIncome` — sum of all income transactions
- `totalNetIncome` — sum of income excluding expense-offset income (`expenseOffsetCategoryId = null`)
- `totalGrossExpenses` — sum of all expense transactions
- `totalExpenseReimbursements` — sum of income transactions that have `expenseOffsetCategoryId`
- `totalNetExpenses` = `totalGrossExpenses - totalExpenseReimbursements`
- `currentBalance` = `totalGrossIncome - totalGrossExpenses` (always gross, regardless of `amountMode`). It is a flow over the filtered period, not money held: it ignores accounts and initial balances. Kept for API compatibility; no web page shows it
- `reportIncome` / `reportExpenses` — `filters.amountMode` (`"net"`, the default, or `"gross"`) selects between the net and gross totals above
- `reportBalance` = `reportIncome - reportExpenses`

Transfers are excluded from all summary calculations.

## Dashboard

The web Dashboard shows income and net expenses from the summary report for the current calendar month (`dateFrom`/`dateTo`/`timeZone` of the viewer's active zone), the net worth estimate from the [financial overview](#financial-overview) with its partial, awaiting-acceptance and disclosure notes, and a cashflow chart of `reportIncome`/`reportExpenses`. Each block shows its own loading and error state instead of a placeholder figure. Amounts in other currencies are converted at current rates.

## Category report

Groups transactions by `(categoryId, type, executionCurrency)`, then collapses to `targetCurrency`. Separately aggregates:
- Expense reimbursements per expense category (from income transactions with `expenseOffsetCategoryId`)
- Income offset amounts per income category (from income transactions with `expenseOffsetCategoryId`)

Category budgets read the same per-category totals (`getCategoryTotals()`), so they cannot disagree with this report; see [monthly budgets](transactions/categories.md#monthly-budgets).

Net expense = gross expense - reimbursements. Net income = gross income - income offsets. `filters.amountMode` selects which figure each row displays and which rows are included (`prepareCategoryChartRows()` in `categoryChartRows.ts` — e.g. in `"gross"` mode a category with only reimbursements and no gross expense is dropped). Rows are chart-ready: sorted by displayed total descending, with a display color/label attached.

## Monthly cashflow

`calculateMonthlyCashflow(transactions, filters?)` in `transactionCalculations.ts` — a pure function operating on whatever `amount` it's given. The caller (`getMonthlyCashflowReport()`) first converts every transaction's `amount` from its own `executionCurrency` to `targetCurrency` (`convertAmount()`), so the amounts this function sums are already in the report's target currency.

Groups by `YYYY-MM` in `filters.timeZone` (default: the profile zone, else UTC; see [Date and time](transactions/README.md#date-and-time)). For each month:
- `grossIncome` — sum of income
- `incomeOffsets` — income with `expenseOffsetCategoryId`
- `netIncome` = `grossIncome - incomeOffsets`
- `grossExpenses` — sum of expenses
- `expenseReimbursements` — income with matching `expenseOffsetCategoryId` (filtered by `filters.categoryIds`)
- `netExpenses` = `grossExpenses - expenseReimbursements`
- `income` = `grossIncome` (alias)
- `expenses` = `grossExpenses` (alias)
- `balance` = `grossIncome - grossExpenses`

The report reads at most `MAX_CASHFLOW_TRANSACTIONS` (100,000) rows, oldest first, fetching one extra to detect the cap. The response carries `partial`: `true` when more rows matched (only the oldest are included), otherwise `false`. The web Reports and Dashboard pages show a partial-data notice and MCP `get_report` adds a `note` saying the figure is partial.

The route layer then adds `reportIncome`/`reportExpenses` per row, selected by `filters.amountMode` the same way as the summary report. Transfers are excluded from cashflow. Category filters apply to both `categoryId` and `expenseOffsetCategoryId`.

## Asset allocation

`GET /reports/asset-allocation?currency=` (`reports/services/assetAllocation.service.ts`), the Reports page section "Holdings only, current estimate", and MCP `get_report` type `asset_allocation`. It splits the value of the holdings in non-archived investment and crypto accounts by asset kind, using the same valuation as account holdings and net worth (see [Holdings and valuations](accounts/holdings.md)). Bank balances are not included, and date, group and category filters do not apply.

- Exact holding values are summed per account currency and kind, converted once, then added per kind; `total` is the sum of the rows. Net worth instead rounds each account in the account's currency and then converts, so the two can differ, per account, by up to half a minor unit of the account currency times the rate, plus the rounding of each kind (USD 10.005 at 20 MXN is 200.20 in net worth and 200.10 here). Percentages have one decimal and may not add to exactly 100.
- A holding without a price or exchange rate (`<account> · <code or name>`), and an account whose currency cannot be converted (its name), are listed in `excluded`; the report is then `partial` and they are never counted as zero.
- A holding valued from an outdated quote (stock, ETF or crypto), a holding converted from USDT with an outdated rate, and an account converted with an outdated crypto rate, are counted and listed in `stale` as `{ name, asOf }`.
- Prices are the latest stored or entered ones. `oldestPriceAt` is when the oldest one in the total was stored (market) or entered (manual); cash and USDT carry no date, and it is `null` when nothing counted has one.
- `accountsWithoutHoldings` names holding accounts that have none.

## Recurring expenses

`GET /reports/recurring-expenses?currency=&timeZone=` (`reports/services/recurringExpenses.service.ts`, rule in `reports/utils/recurringExpenses.ts`), the Reports page section "Likely monthly expenses", and MCP `get_report` type `recurring_expenses`. It is an estimate calculated on each request from the user's `expense` transactions of the last 12 months; nothing is stored, flagged or created.

- A series has the same normalized name (lowercased, trimmed, whitespace collapsed) and execution currency, amounts within 10% of its latest charge, at least 3 charges 25 to 35 local days apart (in `timeZone`, default the profile zone, else UTC), the newest at most 45 days old. Only the latest consecutive run counts; charges dated after today are ignored.
- Charges of another amount under the same name form separate series, so a one-off purchase or a second subscription does not hide one. Identical charges on the same day count once.
- A series is listed only if it is at least a third of the same-name, same-currency charges dated from its first to its last occurrence, so weekly spending at one place is not read as monthly.
- `amount` is the latest charge, in full: shares of a shared expense are not deducted, and the reports' Gross/Net mode does not apply.
- `monthlyEstimate` converts items at current rates, with the same `excluded`, `disclosures` and `pricesAsOf` notes as the other reports: an item without a rate stays listed with `inEstimate: false` and makes the report `partial`; one converted with an outdated price is counted and disclosed as `stale_prices`. The stored `exchangeRate` and `amountInPreferredCurrency` of the transactions are not used.
- At most `MAX_RECURRING_TRANSACTIONS` (20,000) expenses are read, newest first; beyond that `truncated` and `partial` are `true`.

Known limits: any similar expense paid monthly is listed; weekly, annual and irregular cycles, descriptions that change (reference numbers), two charges at a similar price in one month and fewer than 3 occurrences are missed. The one-third rule also hides a real subscription among more than two other same-name charges for each of its own (for example four subscriptions under one name), and it does not remove every coincidence: in simulation, random amounts from 50 to 150 still produced an item for about 4% of weekly and 6% of two-weekly spenders. A price change over 10% starts a new series, listed once it has 3 charges; until then the old price can stay listed for up to 45 days after its last charge. Transfers and income are never included, so refunds and reimbursements are not deducted. Settlement payments recorded as expenses can be listed, since they are expenses in Reports too. Items cannot be dismissed or confirmed.

## Financial overview

`GET /reports/financial-overview?timeZone=` (`reports/services/financialOverview.service.ts`), shown in the Profile General tab (and its net worth on the Dashboard). Both metrics are in the user's `preferredCurrency` (USD fallback) and are computed independently: a failure in one returns `{ status: "error" }` for it while the other is still returned.

- **Net worth (estimate)** = values of non-archived accounts + outstanding amounts owed to me − outstanding amounts I owe. Investment and crypto accounts always use their holdings aggregate, including zero when empty (see [Holdings and valuations](accounts/holdings.md)); other accounts use their transaction-derived balance. A holding without a value is listed in `excluded` as `<account> · <code or name>` and makes the result partial; the account's known subtotal still counts. Only **accepted** shares count (`isCountedShare()`); proposed shares are reported as `awaitingAcceptance` (a count) and are never added. Items whose exchange rate is unavailable are left out and listed in `excluded`, with `partial: true`.
- **Savings rate** = (net income − net expenses) / net income × 100 for the previous complete calendar month in `timeZone`, using the monthly-cashflow net figures. Statuses: `ok`, `no_data` (no income/expense rows that month), `unavailable_income` (net income ≤ 0) and `unavailable_rate` (a conversion failed).
- `disclosures` explain the estimate: `archived_balance_excluded`, `rates_missing`, `past_month_current_rates` (past months converted at current rates), `cross_currency_effects`, `investment_without_holdings` (`investment`/`crypto` accounts without holdings count as zero), `synced_balances`, `crypto_usdt_as_usd` (a counted holding uses a Binance USDT quotation, converted as USDT = USD) `deleted_account_currency_unknown` (last month has an amount from an account deleted before its currency was stored) and `stale_prices` (a counted stock, ETF or crypto holding uses a quote marked `stale`, see [Holdings and valuations](accounts/holdings.md); the figure is unchanged).
