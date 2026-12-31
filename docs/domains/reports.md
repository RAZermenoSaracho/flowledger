# Reports

Located: `apps/api/src/modules/reports/services/read.service.ts`, `reports/utils/reportCurrency.ts`, `reports/utils/categoryChartRows.ts`, and `transactions/utils/transactionCalculations.ts`.

## Report currency

Each report resolves a single `targetCurrency` (`resolveReportCurrency()`): the caller's explicit `filters.currency`, else the [group currency](sharing/README.md#group-currency) when exactly one of the caller's groups is selected and it has one, or else the user's `preferredCurrency` (falling back to `"USD"`). Every report response includes the resolved `currency` alongside its figures.

## Rounding and time zone

One rounding rule in every report, budget, summary, cashflow and group figure: each part (expenses, refunds, others' shares, your own shares; income likewise) is added per source currency, converted at the live rate and rounded once to the target's minor units (`collapseCurrencySums()` in `read.service.ts`, `calculateMonthlyCashflow()`). A net figure is the sum of its rounded parts, the same lines [category records](#category-records) lists. Separately shown figures (categories, months, recurring items) are each rounded on their own, so adding them by hand can differ from a total by a minor unit per part.

Bare dates and months are local days of the request `timeZone`, else the profile zone, else UTC, on web, `/v1` and MCP, the transaction list and summary included. A group's shared budget month follows the group's zone instead.

A transaction applied to an account held in `targetCurrency` is not converted: the figure counts its stored applied amount (`accountAmount`; `destinationAmount` for a transfer into a card), which is what actually moved and includes any fee. `chargedAmount.service.ts` shares this rule with the summary, category, cashflow, card credits, budgets, savings rate and group summary. A row without an applied amount is converted as above. The transaction keeps its original amount and currency. Deleting an account unlinks its rows but stores its currency on them (`deletedAccountCurrency`), so the same applied amount keeps counting, also after its currency alone is corrected (that charge can no longer be restated); a new amount drops it. Accounts deleted before that was stored are not backfilled: their amounts are converted from `amount` at current rates, and the summary, category, cashflow and savings-rate responses, the personal and group category budgets, category records and the group summary add `deleted_account_currency_unknown` to `disclosures` when a stored applied amount shows the row was in another currency than the one it was entered in. A row entered in the figure's own currency is exact and is not disclosed. The [transaction list summary](transactions/README.md) is different: it still uses the value stored when the row was entered.

## Shared expenses

Net figures count the user's own responsibility, the same way in the summary, category report, cashflow, savings rate and category budgets:

- Each **accepted** share of an expense the user owns is taken off that expense: same category, currency and date, whenever it was accepted or paid. A manual participant's share is accepted by definition. Proposed and rejected shares change nothing.
- The user's own accepted share of someone else's expense counts on the expense's date (Uncategorized until a category is chosen for it). Gross figures do not include it.
- Shared income mirrors both rules on net income, except a **refund** (income with an expense-offset category): its share moves expense reimbursement from the owner to the participant and is nobody's income. It stays a refund when only its record is removed.
- Shares of a deleted original are dated by the date stored at deletion. When it is unknown, a date-filtered report leaves them out, lists them in `undatedShares` and is `partial`; no date is made up.
- Shared card income is income for neither side. Card credits still include marked settlement records.
- Cancelling a share (deleting the expense or the sharing) takes it out of both sides' figures. Removing only the record keeps the participant's share counted.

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

`GET /reports/category-records` (also `/v1` and MCP `get_report` type `category_records`) lists what one category figure is made of, behind "How is this calculated?" on personal budgets, group budgets and the report's categories.

- **Net expense** (default): your expenses, refunds, others' accepted shares, shares you accepted.
- **Net income** (`recordType=income`): your income, the refunds in it (they count against expenses), others' accepted shares, shares you accepted.
- `amountMode=gross` keeps the first line only. Omitting `categoryId` explains Uncategorized.
- **Group budget** (`scope=group`): the group's own month and currency. With `categoryId` one category; with `groupId` only, "All group spending", or with `outsideBudgets=true` "Outside budget limits". Your own expenses and refunds with their records, plus one "Other members' records" amount with no records, names or currencies, so only your records date prices or name missing currencies; `stale_prices` is disclosed when anyone's amount uses an outdated price. The total is the budget's own calculation, and `404` unless you are a member of the group.
- **Budget totals**: "All budgets" and "Group budget" are the sum of their category cards, which filters or paging can partly hide.

Signed subtotals add up to the total, which equals the figure explained. A line keeps every record's exact amount and lists one sum per currency (`currencies`), each converted once ("EUR 350.00 at 1.1549 = 404.22"); the subtotal adds those. A row's `counted` is only its own approximate conversion. Amounts are shown rounded, so `rounding` (per line, and for the total) names what the shown sums lack to add up: at most half a minor unit per part. A sum with no exchange rate is never shown as zero: its line is `partial`, with the known part as `subtotal` or `null` when nothing converted (`total` likewise), and the response names your missing currencies and the date of outdated rates. `limit` (default 20) caps the records returned per line, never a subtotal, `rounding` or `count`. `settlements` lists your own records that match the figure but are left out as "Settlement, not counted". Rows link to your own transaction or to a shared expense you can already open; nobody else's category or account appears.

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

## Asset allocation

`GET /reports/asset-allocation?currency=` (`reports/services/assetAllocation.service.ts`), the Reports page section "Holdings and cash, current estimate", and MCP `get_report` type `asset_allocation`. It splits the value of the cash and holdings of non-archived investment and crypto accounts by asset kind, using the same valuation as account holdings and net worth (see [Holdings and valuations](accounts/holdings.md)). Positive account cash counts under `fiat` (Cash); negative cash is left out of the rows, the account is named in `negativeCash` and the report is `partial`. Other account balances are not included, and date, group and category filters do not apply.

- Exact holding values are summed per account currency and kind, converted once, then added per kind; `total` is the sum of the rows. Net worth instead rounds each account in the account's currency and then converts, so the two can differ, per account, by up to half a minor unit of the account currency times the rate, plus the rounding of each kind (USD 10.005 at 20 MXN is 200.20 in net worth and 200.10 here). Percentages have one decimal and may not add to exactly 100.
- A holding without a price or exchange rate (`<account> · <code or name>`), and an account whose currency cannot be converted (its name), are listed in `excluded`; the report is then `partial` and they are never counted as zero.
- A holding valued from an outdated quote (stock, ETF or crypto), a holding converted from USDT with an outdated rate, and an account converted with an outdated crypto rate, are counted and listed in `stale` as `{ name, asOf }`.
- Prices are the latest stored or entered ones. `oldestPriceAt` is when the oldest one in the total was stored (market) or entered (manual); cash and USDT carry no date, and it is `null` when nothing counted has one.
- `accountsWithoutHoldings` names holding accounts that have neither holdings nor cash.

## Recurring expenses

`GET /reports/recurring-expenses?currency=&timeZone=` (`reports/services/recurringExpenses.service.ts`, rule in `reports/utils/recurringExpenses.ts`), the Reports page section "Likely monthly expenses", and MCP `get_report` type `recurring_expenses`. It is an estimate calculated on each request from the last 12 months; nothing is stored, flagged or created. Each charge is the user's [personal net expense](#recurring-charges).

### Recurring charges

- The user's own `expense` transaction is matched into series by its full amount, so a month shared differently (accepted, not accepted) does not hide a series. The series reports and sums the latest charge less the accepted shares of others (1000 of rent with 500 accepted counts 500); a share not accepted yet reduces nothing. When only the latest charge is fully covered, the previous one's net part is reported instead; when the latest two are, the series is not listed.
- The shares the user accepted of one shared expense, summed per currency, are one charge, matched by that sum, under the shared expense's title and date (the stored ones if it was removed), in the share's currency and the category the user filed it under, whether it is settled or not.
- Records marked as settlement never count, so settling a share does not count it again.
- A refund, or a share of one, is not a charge and lowers no series: it offsets a category, not one expense. Only expenses can make this estimate partial: a removed income's share with no stored date is not reported here.

- A series has the same normalized name (lowercased, trimmed, whitespace collapsed) and execution currency, amounts within 10% of its latest charge, at least 3 charges 25 to 35 local days apart (in `timeZone`, default the profile zone, else UTC), the newest at most 45 days old. Only the latest consecutive run counts; charges dated after today are ignored.
- Charges of another amount under the same name form separate series, so a one-off purchase or a second subscription does not hide one. Identical charges on the same day count once.
- A series is listed only if it is at least a third of the same-name, same-currency charges dated from its first to its last occurrence, so weekly spending at one place is not read as monthly.
- `amount` is the latest charge's net amount (see above) in its execution currency; the reports' Gross/Net mode does not apply.
- `monthlyEstimate` values items as the reports do: the applied account amount where the report currency is the account's, else current rates, with the same `excluded`, `disclosures`, `pricesAsOf` and `undatedShares` notes. An item without a rate stays listed with `inEstimate: false` and makes the report `partial`; one converted with an outdated price is counted and disclosed as `stale_prices`. A share removed before its date was stored cannot be dated, so it is named in `undatedShares` and counted nowhere. The stored `exchangeRate` and `amountInPreferredCurrency` of the transactions are not used.
- At most `MAX_RECURRING_TRANSACTIONS` (20,000) own expenses are read, newest first; beyond that `truncated` and `partial` are `true`.

Known limits: any similar expense paid monthly is listed; weekly, annual and irregular cycles, descriptions that change (reference numbers), two charges at a similar price in one month and fewer than 3 occurrences are missed. The one-third rule also hides a real subscription among more than two other same-name charges for each of its own (for example four subscriptions under one name), and it does not remove every coincidence: in simulation, random amounts from 50 to 150 still produced an item for about 4% of weekly and 6% of two-weekly spenders. A price change over 10% starts a new series, listed once it has 3 charges; until then the old price can stay listed for up to 45 days after its last charge. Transfers and income are never included, so refunds are not deducted. A share accepted late changes the payer's earlier net amounts, which can split or join a series. Items cannot be dismissed or confirmed.

## Financial overview

`GET /reports/financial-overview?timeZone=` (`reports/services/financialOverview.service.ts`), shown in the Profile General tab (and its net worth on the Dashboard). Both metrics are in the user's `preferredCurrency` (USD fallback) and are computed independently: a failure in one returns `{ status: "error" }` for it while the other is still returned.

- **Net worth (estimate)** = values of non-archived accounts + outstanding amounts owed to me − outstanding amounts I owe. Investment and crypto accounts use their cash plus holdings (see [Holdings and valuations](accounts/holdings.md)); other accounts use their transaction-derived balance. A holding without a value is listed in `excluded` as `<account> · <code or name>` and makes the result partial; the account's known subtotal still counts. Only **accepted** shares count (`isCountedShare()`); proposed shares are reported as `awaitingAcceptance` (a count) and are never added. Items whose exchange rate is unavailable are left out and listed in `excluded`, with `partial: true`.
- **Savings rate** = (net income − net expenses) / net income × 100 for the previous complete calendar month in `timeZone`, using the monthly-cashflow net figures. Statuses: `ok`, `no_data` (no income/expense rows that month), `unavailable_income` (net income ≤ 0) and `unavailable_rate` (a conversion failed).
- `disclosures` explain the estimate: `archived_balance_excluded`, `rates_missing`, `past_month_current_rates` (past months converted at current rates), `cross_currency_effects`, `negative_account_cash` (an `investment` or `crypto` account has negative cash), `synced_balances`, `crypto_usdt_as_usd` (a counted holding uses a Binance USDT quotation, converted as USDT = USD) `deleted_account_currency_unknown` (last month has an amount from an account deleted before its currency was stored) and `stale_prices` (a counted stock, ETF or crypto holding uses a quote marked `stale`, see [Holdings and valuations](accounts/holdings.md); the figure is unchanged).
