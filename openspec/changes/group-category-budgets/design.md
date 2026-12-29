## Context

`listCategoryBudgets` reads limits from `CategoryUser` and spending from `getCategoryTotals`, which is scoped to one user. A group category has one `CategoryUser` row per member, removed when the member leaves. No all-member figure exists: reports and the Group summary cover only the viewer's transactions. A group has no currency or time zone. #295 (`net-shared-expense-reporting`) makes `getCategoryTotals` net of accepted shares through `shareOffsets.service.ts`, a rule about one person's responsibility.

## Decisions

### Storage (one migration, no backfill)
- `Group.currency String?`.
- `model GroupCategoryBudget { categoryId String @id; amount Decimal @db.Decimal(38,18); currency String; category Category (onDelete: Cascade) }`.
- `CategoryUser` rejected: one limit would be copied per member and lost with a membership. Columns on `Category` rejected: every `category: true` include would return them, including to a former member through their own old transactions.

### Group currency
- `groupSchema` gains `currency: currencyCodeSchema.optional()`; it flows into `POST`/`PUT /groups`, `/v1` and MCP `create_group`/`update_group`. It can be changed, not unset.
- `updateGroup` already requires `getGroupAdmin`. History is what other group settings have: the `/v1` and MCP write audit; no new table.
- Existing and new groups start unset. Nothing is derived from anyone's preference. Until it is set, limits are refused (`400`, naming the setting) and the budget view asks an admin to set it.

### Writes
For a group category, `updateCategory` (admin-only through `getEditableCategory`) upserts or deletes the `GroupCategoryBudget` row with `currency = group.currency`, checked by `exceedsCurrencyPrecision`, in one `runSerializable` transaction that also re-checks the admin role. The write carries `monthlyBudgetCurrency`; a mismatch is `409`, so a form left open across a currency change cannot save in the new one. An archived category or group and a non-expense category are rejected with `400`.

### Currency change
A limit keeps its amount and currency. While they differ from the group currency it is **not counted**: the read lists it under `pending` with its original amount, marks `total` partial with a `note`, and an admin re-enters it in the new currency. Changing the currency back counts it again. Rejected: converting the limit, which moves it daily and fails without a rate.
- The General tab, when the currency draft differs and limits exist (same budgets query), says before saving: "N limits in X will not count until re-entered in Y. Transactions are not changed."
- `CategoryForm` already handles a limit in another currency (`currentBudgetCurrency` hint; untouched is not sent).
- `update_group` and `update_category` descriptions say the same.

### Group spending
A new `getGroupCategoryTotals(groupId, filters, converter, gaps)` beside `getCategoryTotals`, using the same `collapseCurrencySums` and `dateRangeWhere`, with two queries by category and currency:
- expenses: `{ groupId, type: "expense" }`;
- offsets: `{ groupId, type: "income", expenseOffsetCategoryId: { not: null } }`;
- both scoped to the caller's membership and `NOT: settlementTransactionWhere`: a settlement request on either side, or a `settlement_payment` relation, which outlives the request when sharing is removed.

So the payer's expense counts once at full amount whatever the acceptance, payment or reversal state, and neither settlement transaction counts whichever categories were chosen. Other offsets (a shop refund) subtract; transfers never count; former members' transactions count; no category falls into unbudgeted. A separate function is chosen over a scope option on `getCategoryTotals`: #295's share rows and `creditorSettlementRequest` filters must not apply and would overwrite the group's own.

This differs on purpose from a member's group-filtered report, which after #295 is net of accepted shares.

### Read
`GET /categories/budgets?groupId=&timeZone=` (same controller on `/v1`; MCP `list_budgets`). After `getGroupMembership`, the response is the personal shape with `currency` = group currency or `null`, plus:
- `total.percent` (both scopes, moved into `figures`); `total` is `null` when no limit counts;
- `unbudgeted: { currency, spent, partial, note? } | null`: group spending outside counted limits, `null` only without a group currency.;
- `spending: { currency, spent, partial, note? } | null`: all group spending, so the web adds no amounts itself.
- `pending: [{ categoryId, name, limit, currency }]`.

### Privacy
The response holds category names, limits, month and sums. It never holds a member, transaction name, description, date, payer or id, and does not return `converter.notes()` (`excluded`, `pricesAsOf`), which would expose a currency someone used. Partial notes are the fixed sentences. Errors name no other record.

Notice, one shared sentence ("Expenses filed in a group category count toward group totals that all members can see. Names, descriptions and dates of your transactions are not shown."): under the category field of the transaction create and edit forms when the transaction has a group, on the group budget card, and in the `create_transaction`, `update_transaction` and `list_budgets` MCP descriptions. Imports and settlement approvals need none: imports are personal and settlement transactions do not count.

### Reports and summary
- `resolveReportCurrency`: explicit `filters.currency`, else the group currency when exactly one group is selected, the caller is a member and it is set, else the preference. REST, `/v1` and MCP share it.
- The Reports page sends an explicit currency today, so it applies the same default until the user picks one.
- `getGroupById` summary uses `group.currency` else the preference (already returns `summary.currency`; the web uses it).
- No group, several groups, transaction lists, debts and settlements are unchanged. Report figures stay viewer-scoped.

### Time zone and month
One zone for the group, for every viewer and surface: the profile zone of its earliest admin who has one (the creator while still an admin), else UTC. No new setting. A requested `timeZone` is ignored for a group; the response and card name the zone. A change of that admin's profile zone, or of who is admin, moves the month boundary.

### Web
`GroupHeader` gains a currency field (`CurrencySelect`) on the existing draft. `GroupCategoriesSection` adds the summary card (`BudgetProgress`, spending outside limits, notice, unset-currency prompt) and passes budgets to `CategoryCard`; `useGroupCategoryManagement.updateCategory` sends `monthlyBudget` and invalidates `category-budgets`.

## Former members

Transaction responses include the group without `currency`, since a former member still reads their own records.

## Risks

- A category with one purchase reveals its amount. Accepted by the owner.
- After a direct settle no transaction is created. If the debtor records their share by hand under the group it counts again, unless the creditor records an offsetting income.
- A settlement transaction counts again only if sharing is removed (dropping the request) and its counterpart is also deleted (dropping the relation). Closing it needs a new transaction column.
- Current exchange rates move foreign-currency figures.
