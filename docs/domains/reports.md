# Reports

Located: `apps/api/src/modules/reports/services/read.service.ts`, `reports/utils/reportCurrency.ts`, `reports/utils/categoryChartRows.ts`, and `transactions/utils/transactionCalculations.ts`.

## Report currency

Each report resolves a single `targetCurrency` (`resolveReportCurrency()`): the caller's explicit `filters.currency`, else the [group currency](sharing/README.md#group-currency) when exactly one of the caller's groups is selected and it has one, or else the user's `preferredCurrency` (falling back to `"USD"`). Transactions are stored (and, for the summary/category reports, grouped by Prisma `groupBy`) per their own `executionCurrency`; each currency's subtotal is then converted to `targetCurrency` at the live exchange rate and summed (`collapseCurrencySums()` / `sumCurrencyRows()` in `read.service.ts`; the cashflow report converts row by row). Every report response includes the resolved `currency` alongside its figures.

A transaction applied to an account held in `targetCurrency` is not converted: the figure counts its stored applied amount (`accountAmount`; `destinationAmount` for a transfer into a card), which is what actually moved and includes any fee. `chargedAmount.service.ts` shares this rule with the summary, category, cashflow, card credits, budgets, savings rate and group summary. A row without an applied amount is converted as above. The transaction keeps its original amount and currency. Deleting an account unlinks its rows, so their history is converted at the current rate again. The [transaction list summary](transactions/README.md) is different: it still uses the value stored when the row was entered.

## Shared expenses

Net figures count the user's own responsibility, the same way in the summary, category report, cashflow, savings rate and category budgets:

- Each **accepted** share of an expense the user owns is taken off that expense: same category, currency and date, whenever it was accepted or paid. A manual participant's share is accepted by definition. Proposed and rejected shares change nothing.
- The user's own accepted share of someone else's expense counts on the expense's date (Uncategorized until a category is chosen for it). Gross figures do not include it.
- Shared income mirrors both rules on net income, except a **refund** (income with an expense-offset category): its share moves expense reimbursement from the owner to the participant and is nobody's income.
- Shared card income is income for neither side. Card credits still include marked settlement records.
- Once the expense or the sharing is removed, neither side of the share is counted any more.

Money paid between people is not income or expense: see [settlement records](#settlement-records). Past months are recalculated, because nothing is stored per month. Example: in March you paid 3,000 for dinner and two people accepted 1,000 each; they pay you in April. March Food is 1,000, April Food 0, and your account balance still rises by 2,000 in April.

## Settlement records

A transaction with `isSettlement` ("Settlement, not counted") counts in no income or expense figure, gross or net. It stays in lists, account balances and card billing: cash movements never change. Approving a settlement marks both records it creates, and the mark is locked while a settlement names the record. Otherwise its owner can set or clear it on an income or expense that is not shared, for example a payment recorded by hand after settling directly. A marked record cannot be shared. The mark stays when the expense it paid is unshared or deleted.

## Summary

- `totalGrossIncome` — sum of all income transactions
- `totalNetIncome` — sum of income excluding expense-offset income (`expenseOffsetCategoryId = null`) and others' [shares](#shared-expenses) of shared income
- `totalGrossExpenses` — sum of all expense transactions
- `totalExpenseReimbursements` — income transactions that have `expenseOffsetCategoryId`, plus others' accepted shares minus your own ([shared expenses](#shared-expenses))
- `totalNetExpenses` = `totalGrossExpenses - totalExpenseReimbursements`
- `currentBalance` = `totalGrossIncome - totalGrossExpenses` (always gross, regardless of `amountMode`). It is a flow over the filtered period, not money held: it ignores accounts and initial balances. Kept for API compatibility; no web page shows it
- `reportIncome` / `reportExpenses` — `filters.amountMode` (`"net"`, the default, or `"gross"`) selects between the net and gross totals above
- `reportBalance` = `reportIncome - reportExpenses`

Transfers are excluded from all summary calculations.

## Dashboard

The web Dashboard shows income and net expenses from the summary report for the current calendar month (`dateFrom`/`dateTo`/`timeZone` of the viewer's active zone), the net worth estimate from the [financial overview](#financial-overview) with its partial, awaiting-acceptance and disclosure notes, and a cashflow chart of `reportIncome`/`reportExpenses`. Each block shows its own loading and error state instead of a placeholder figure. Amounts in other currencies are converted at current rates.

## Category report

Groups transactions by `(categoryId, type, executionCurrency)`, then collapses to `targetCurrency`. Separately aggregates:
- Expense reimbursements per expense category (offset income and [accepted shares](#shared-expenses))
- Income offset amounts per income category (offset income and [shares](#shared-expenses) of shared income)

Category budgets read the same per-category totals (`getCategoryTotals()`), so they cannot disagree with this report; see [monthly budgets](transactions/categories.md#monthly-budgets).

Net expense = gross expense - reimbursements. Net income = gross income - income offsets. `filters.amountMode` selects which figure each row displays and which rows are included (`prepareCategoryChartRows()` in `categoryChartRows.ts` — e.g. in `"gross"` mode a category with only reimbursements and no gross expense is dropped). Rows are chart-ready: sorted by displayed total descending, with a display color/label attached.

## Category records

`GET /reports/category-records` (also `/v1` and MCP `get_report` type `category_records`) lists what an expense category's net figure is made of, for the category report's "Show records" and the budgets'. Four lines, each with its records: your expenses, refunds, others' accepted shares, and shares you accepted. Their signed subtotals add up to the total, which equals the report's and the budget's net figure. Each subtotal sums its records per currency and converts each sum once, so records converted one by one can differ from it by rounding. A sum with no exchange rate is never shown as zero: its line is `partial`, with the known part as `subtotal` or `null` when nothing converted (`total` likewise), and the response names the missing currencies and the date of outdated rates. `limit` (default 20) caps the records returned per line, never a subtotal or `count`. Rows link to your own transaction or to a shared expense you can already open; nobody else's category or account appears. Omitting `categoryId` explains Uncategorized.

## Monthly cashflow

`calculateMonthlyCashflow(transactions, filters?)` in `transactionCalculations.ts` — a pure function operating on whatever `amount` it's given. The caller (`getMonthlyCashflowReport()`) first converts every transaction's `amount` from its own `executionCurrency` to `targetCurrency` (`convertAmount()`), so the amounts this function sums are already in the report's target currency.

Groups by `YYYY-MM` in `filters.timeZone` (default: the profile zone, else UTC; see [Date and time](transactions/README.md#date-and-time)). For each month:
- `grossIncome` — sum of income
- `incomeOffsets` — income with `expenseOffsetCategoryId`, and [shares](#shared-expenses) of shared income
- `netIncome` = `grossIncome - incomeOffsets`
- `grossExpenses` — sum of expenses
- `expenseReimbursements` — income with matching `expenseOffsetCategoryId`, and accepted shares of the month's expenses (filtered by `filters.categoryIds`)
- `netExpenses` = `grossExpenses - expenseReimbursements`
- `income` = `grossIncome` (alias)
- `expenses` = `grossExpenses` (alias)
- `balance` = `grossIncome - grossExpenses`

The report reads at most `MAX_CASHFLOW_TRANSACTIONS` (100,000) rows, oldest first, fetching one extra to detect the cap. The response carries `partial`: `true` when more rows matched (only the oldest are included), otherwise `false`. The web Reports and Dashboard pages show a partial-data notice and MCP `get_report` adds a `note` saying the figure is partial.

The route layer then adds `reportIncome`/`reportExpenses` per row, selected by `filters.amountMode` the same way as the summary report. Transfers are excluded from cashflow. Category filters apply to both `categoryId` and `expenseOffsetCategoryId`.

## Financial overview

`GET /reports/financial-overview?timeZone=` (`reports/services/financialOverview.service.ts`), shown in the Profile General tab (and its net worth on the Dashboard). Both metrics are in the user's `preferredCurrency` (USD fallback) and are computed independently: a failure in one returns `{ status: "error" }` for it while the other is still returned.

- **Net worth (estimate)** = values of non-archived accounts + outstanding amounts owed to me − outstanding amounts I owe. Investment and crypto accounts always use their holdings aggregate, including zero when empty (see [Holdings and valuations](accounts/holdings.md)); other accounts use their transaction-derived balance. A holding without a value is listed in `excluded` as `<account> · <code or name>` and makes the result partial; the account's known subtotal still counts. Only **accepted** shares count (`isCountedShare()`); proposed shares are reported as `awaitingAcceptance` (a count) and are never added. Items whose exchange rate is unavailable are left out and listed in `excluded`, with `partial: true`.
- **Savings rate** = (net income − net expenses) / net income × 100 for the previous complete calendar month in `timeZone`, using the monthly-cashflow net figures. Statuses: `ok`, `no_data` (no income/expense rows that month), `unavailable_income` (net income ≤ 0) and `unavailable_rate` (a conversion failed).
- `disclosures` explain the estimate: `archived_balance_excluded`, `rates_missing`, `past_month_current_rates` (past months converted at current rates), `cross_currency_effects`, `investment_without_holdings` (`investment`/`crypto` accounts without holdings count as zero), `synced_balances`, `crypto_usdt_as_usd` (a counted holding uses a Binance USDT quotation, converted as USDT = USD) and `stale_prices` (a counted stock, ETF or crypto holding uses a quote marked `stale`, see [Holdings and valuations](accounts/holdings.md); the figure is unchanged).
