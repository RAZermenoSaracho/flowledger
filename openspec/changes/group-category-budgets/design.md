## Context

`listCategoryBudgets` (`categories/services/budget.read.service.ts`) reads limits from `CategoryUser` and spending from `getCategoryTotals` (`reports/services/read.service.ts`), which is scoped to one user through `baseReportWhere` and `offsetReportWhere`. A group category has one `CategoryUser` row per member, removed when the member leaves. No all-member report exists today: every report and the Group summary cover only the viewer's transactions. A group has no currency or time zone.

## Decisions

### Storage
`model GroupCategoryBudget { categoryId String @id; amount Decimal @db.Decimal(38,18); currency String; category Category (onDelete: Cascade) }`.
- `CategoryUser` rejected: one limit would be copied per member and lost with a membership.
- Two columns on `Category` rejected: every `category: true` include would return them, including to a former member through their own old transactions. A relation that is not included cannot leak.

### Writes
`updateCategory` already authorizes group categories as admin-only (`getEditableCategory` -> `getGroupAdmin`). For a group category, `monthlyBudget` upserts or deletes the `GroupCategoryBudget` row in one `runSerializable` transaction. An archived category, an archived group or a non-expense category is rejected with 400. Precision uses `exceedsCurrencyPrecision`. REST, `/v1` and MCP `update_category` share this path.

### Currency (owner decision 1)
The currency of the group's existing active limits; the first limit takes the setting admin's preferred currency (`USD` fallback). The serializable transaction keeps two first writes from diverging. It changes only when all limits are cleared. A restored archived category can still carry an older currency; `total` is then `null`, as for personal budgets.

### One calculation
`reportFilters.ts` gets `type ReportScope = string | { groupId: string }` and one `scopeWhere(scope)` used by `baseReportWhere` and `offsetReportWhere`; `getCategoryTotals` takes the scope. A string stays `{ userId }`. A group scope is every member's rows of that group, excluding both transactions a settlement approval created:
`{ groupId, debtorSettlementRequest: { is: null }, creditorSettlementRequest: { is: null } }`.
- The payer's expense counts once, at its full amount, whatever the share acceptance, payment or reversal state. Shares are never read.
- Excluding the settlement pair rather than netting it keeps the figure right when the creditor changes or clears the expense offset, or the debtor picks another category.
- Other income with an expense offset (a shop refund) still subtracts. Transfers never count.
- Former members' transactions keep counting.
- Figures equal the sum of the members' group-filtered category reports when settlements use the default categories.
- #295's accepted-share netting is a personal rule and MUST NOT run for a group scope.

### Read
`GET /categories/budgets?groupId=&timeZone=` (same controller on `/v1`; MCP `list_budgets`). `listCategoryBudgets(userId, timeZone, groupId?)` checks `getGroupMembership`, then reads active expense categories' `GroupCategoryBudget` rows. The response shape is the personal one, plus for a group `unbudgeted: { currency, spent, partial, note? } | null`: group spending in categories without a listed limit, including no category. It is `null` only when `total` cannot be formed because of mixed currencies. With no limits it is in the viewer's preferred currency, which is also the top-level `currency`; otherwise `currency` is the group's. `total` gains `percent` (both scopes, moved into `figures`). Total group spending is `total.spent + unbudgeted.spent`; the web shows it.

### Time zone and month
As the reports: request `timeZone`, else the viewer's profile zone, else UTC. Members in different zones can differ for a few hours at a month boundary.

### Web
`GroupCategoriesSection` queries `["category-budgets", groupId]`, shows one summary card with `BudgetProgress` ("All budgets") and the unbudgeted line, and passes `budget` to `CategoryCard` and `budgetCurrency` (admins, active group) to both forms' edit path. `useGroupCategoryManagement.updateCategory` sends `monthlyBudget` and invalidates `category-budgets`. The create form has no budget field, as today.

### Alerts
Not built. #273 can call the same read; recipients need separate approval.

## Risks

- Members now see per-category totals that include other members' unshared transactions filed in the group (owner decision 2). A category with one purchase reveals its amount.
- After a direct settle no transaction is created. If the debtor then records their share by hand under the group, it counts again, as in the reports, unless the creditor records an offsetting income.
- Current exchange rates move foreign-currency figures; converting one group sum can differ by a minor unit from summing members' reports.
