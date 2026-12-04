# Categories

Two scopes:

1. **Personal categories** — `groupId = null`. Accessible to one user via `CategoryUser` join.
2. **Group categories** — `groupId` set. Accessible to all group members.

Categories have a `type` (`income` or `expense`). This type is enforced when assigning categories to transactions and imported transactions.

## Expense offset categories

An income transaction can have an `expenseOffsetCategoryId`. This is used for settlement income transactions — the creditor receives money that "offsets" an expense in a specific category (e.g., "Received rent payment → offset Housing expense").

In reports, expense offset amounts are subtracted from the expense category's net total and from the income category's net total, preventing double-counting of settlement flows.
