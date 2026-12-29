# Categories

Two scopes:

1. **Personal categories** — `groupId = null`. Accessible to one user via `CategoryUser` join.
2. **Group categories** — `groupId` set. Accessible to all group members.

Categories have a `type` (`income` or `expense`). This type is enforced when assigning categories to transactions and imported transactions.

## Expense offset categories

An income transaction can have an `expenseOffsetCategoryId`. This is used for settlement income transactions — the creditor receives money that "offsets" an expense in a specific category (e.g., "Received rent payment → offset Housing expense").

In reports, expense offset amounts are subtracted from the expense category's net total and from the income category's net total. A settlement income that repays an already deducted share is [not subtracted again](../reports.md#shared-expenses).

## Monthly budgets

A user can set one standing monthly limit on their own active personal expense category (`monthlyBudget` on the category update; `null` clears it). The limit must be greater than zero and is stored on the user's `CategoryUser` row with the currency it was entered in (the preferred currency then, `USD` fallback), so changing the preference never reinterprets it. Income and archived categories are rejected with `400`; group categories follow [group budgets](#group-budgets).

`GET /categories/budgets` reports the current local month (request `timeZone`, else profile zone, else UTC):

- `spent` is the [category report](../reports.md#category-report)'s net expense for that month and currency, computed by the same function (`getCategoryTotals()`). Transfers, including card payments, never count; card purchases do. A refund or reimbursement counts only when recorded as income with the category as expense offset, and can make `spent` negative. A shared expense counts for whoever paid it less the [accepted shares](../reports.md#shared-expenses); settling them changes nothing further.
- `remaining` is negative when over budget; `percent` is rounded down.
- `limit`, `spent` and `remaining` are exact decimal strings.
- `partial` marks a budget with an amount that had no exchange rate and is left out; `note` says so, in the same words on every surface. `note` also says when `spent` includes an amount converted with an outdated crypto price. `total` is `null` unless every budget uses one currency.
- Archived categories and categories changed to income are left out; the stored limit returns if reverted. Deleting the category deletes the limit.

There are no alerts, per-month amounts, rollover or past-month view.

## Group budgets

A group admin sets one shared monthly limit on an active expense category of an active group through the same category update; every member reads them with `GET /categories/budgets?groupId=` (`/v1` too, MCP `list_budgets`). The group budget is always the sum of the limits. Limits live in `GroupCategoryBudget`, apart from `Category`, so no category include returns them to anyone outside the group.

The month follows one time zone for every viewer and surface: the profile zone of the group's earliest admin who has one (its creator while still an admin), else UTC; a `timeZone` parameter is ignored and the response and card name the zone. If that admin leaves, loses the role or changes their profile zone, the month boundary moves with the zone that now applies. Both transactions of a settlement are recognised by their request or, once sharing is removed, by their `settlement_payment` relation. A group limit is sent with `monthlyBudgetCurrency`, the currency it was typed in, and refused with `409` if the group currency has changed.

A group figure uses the same currency conversion as personal reports, but counts every expense filed in the group once in full, minus expense offsets and without the two transactions a settlement approval creates, so it differs from a member's own report, which is net of accepted shares and covers only that member's records.

- A limit is stored in the [group currency](../sharing/README.md#group-currency) and refused while the group has none.
- After a currency change a limit keeps its amount and currency, is listed under `pending`, is not counted and makes `total` partial, until an admin saves it again or the currency is restored. Nothing is converted.
- `unbudgeted` is the spending outside counted limits (including no category) and `spending` all of it. `total` is `null` when no limit counts.
- The response holds category names, limits, the month and sums only: no member, description, date, id or transaction currency. The web says that filed expenses count toward totals all members see.
- Known limit: a settlement transaction is counted again once both its markers are gone. Example: 1000 of a 3000 expense is settled, the settlement is reversed with the payer removing their own income and the other person keeping their expense, then sharing is turned off: the group shows 4000.
- After a direct settlement no transaction is created; a debtor who records their share by hand in the group is counted again unless the creditor records an offsetting income.
