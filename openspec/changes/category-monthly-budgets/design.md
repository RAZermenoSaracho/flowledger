## Context

`getByCategoryReport` computes net expense per category: expense rows minus income rows that name the category in `expenseOffsetCategoryId`, converted at current rates, local month from `resolveEffectiveTimeZone`. `CategoryUser` holds one row per user and category. Categories have no parent, so there are no subcategories.

## Decisions

- **Storage:** `CategoryUser.monthlyBudget Decimal? @db.Decimal(38,18)` and `monthlyBudgetCurrency String?`. Migration `add_category_monthly_budget`: two nullable columns, no backfill. A separate `Budget` model is rejected: it would repeat the same key and add CRUD.
- **Currency** is stored with the amount (the preferred currency at save time, USD fallback), so changing the preference never reinterprets a number.
- **Writes:** `updateCategorySchema` gains `monthlyBudget: positive decimal string | null`. `updateCategory` writes it to the caller's `CategoryUser` row and keeps it out of `category.update`. Group or income categories return 400. REST, `/v1` PUT and MCP `update_category` get it for free.
- **One calculation:** extract the per-category total step of `getByCategoryReport` into a function returning exact `Decimal`s, with an optional `unconverted` set. The report passes none and keeps failing on a missing rate. Budgets pass one and mark that category partial.
- **Read:** `GET /categories/budgets?timeZone=` returns `{ month, currency, budgets: [{ categoryId, name, color, limit, currency, spent, remaining, percent, partial, note? }], total }`; amounts are decimal strings and `note` accompanies `partial: true`. It runs the calculation once per distinct budget currency with `dateFrom`/`dateTo` of the current local month. `total` is `{ currency, limit, spent, remaining, partial, note? }` when every budget shares one currency, else `null`. The top-level `currency` is the one a new limit is stored in, so the web form can label its field.
- **Semantics inherited from the report:** transfers (including card payments) never count; card purchases do; a refund or reimbursement counts only when recorded as income with the category as expense offset, and can make `spent` negative; a shared expense counts in full for whoever paid it until the other shares are recorded as offsets; a participant's share counts when their own expense transaction exists.
- **Months:** the same limit applies to every month; only the current month is shown, so no history of limits is needed.
- **Archived category or type changed to income:** left out of the list and totals; the stored value returns if reverted. **Deleted category:** the row cascades.

## Follow-up: alerts

Owner decision: the first release ships without alerts; the 80% and 100% alerts are task #273.

Separate change: `NotificationType` value, `dedupeKey` `budget:<categoryId>:<YYYY-MM>:<80|100>`, `createNotifications`, evaluated in `NotificationRunWorker.maintain()` beside `runCreditCardReminders` using the profile time zone and this same calculation. Deferred so the first release needs no worker change and no alert noise.

## Risks

- Current rates move a foreign-currency figure from day to day, exactly as the report does.
- A payer of a shared expense sees the whole amount until reimbursed. Changing that would make budgets disagree with the report.
