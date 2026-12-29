# Categories

Two scopes:

1. **Personal categories** — `groupId = null`. Accessible to one user via `CategoryUser` join.
2. **Group categories** — `groupId` set. Accessible to all group members.

Categories have a `type` (`income` or `expense`). This type is enforced when assigning categories to transactions and imported transactions.

## Expense offset categories

An income transaction can have an `expenseOffsetCategoryId`. This is used for refunds and reimbursements recorded by hand (e.g., a shop refund offsetting Shopping). Money a participant pays for their share is a [settlement record](../reports.md#settlement-records) instead.

In reports, expense offset amounts are subtracted from the expense category's net total and from the income category's net total. [Settlement records](../reports.md#settlement-records) are not counted at all.

## Monthly budgets

A user can set one standing monthly limit on their own active personal expense category (`monthlyBudget` on the category update; `null` clears it). The limit must be greater than zero and is stored on the user's `CategoryUser` row with the currency it was entered in (the preferred currency then, `USD` fallback), so changing the preference never reinterprets it. Group, income and archived categories are rejected with `400`.

`GET /categories/budgets` reports the current local month (request `timeZone`, else profile zone, else UTC):

- `spent` is the [category report](../reports.md#category-report)'s net expense for that month and currency, computed by the same function (`getCategoryTotals()`). Transfers, including card payments, never count; card purchases do. A refund or reimbursement counts only when recorded as income with the category as expense offset, and can make `spent` negative. A shared expense counts for whoever paid it less the [accepted shares](../reports.md#shared-expenses), and each participant counts their own; settling them changes nothing.
- A participant may file an accepted share under any active category of theirs, personal or of a Group they belong to, of the record's type (a refund's share takes an expense category). It is optional, can be changed or cleared later on their own participant row, and nobody else ever sees it. Unfiled shares are Uncategorized.
- `groupSpending` lists the user's own net expense of the month in Group categories, their records and accepted shares, without personal limits. After leaving a Group its amounts stay, named "Former group".
- `remaining` is negative when over budget; `percent` is rounded down.
- `limit`, `spent` and `remaining` are exact decimal strings.
- `partial` marks a budget with an amount that had no exchange rate and is left out; `note` says so, in the same words on every surface. `note` also says when `spent` includes an amount converted with an outdated crypto price. `total` is `null` unless every budget uses one currency.
- Archived categories and categories changed to income are left out; the stored limit returns if reverted. Deleting the category deletes the limit.

There are no alerts, per-month amounts, rollover or past-month view.
