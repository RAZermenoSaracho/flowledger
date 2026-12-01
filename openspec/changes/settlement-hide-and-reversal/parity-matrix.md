# Debts and Transactions interface-parity matrix

Baseline: `razs_ai` at 32c157a4 (static read of routes, `v1.*.routes.ts` and `mcp/controllers/tools.*.ts`). Legend: Y exists, N missing, n/a not applicable by nature. "After" is the state once this change is implemented. Gap size: S = route/tool over an existing service plus tests; M = new tool/route with a large input schema or fan-out behavior; L = new feature.

## Debts

| Operation | Web | REST | /v1 | MCP | Gap to close | Size |
|---|---|---|---|---|---|---|
| List debts | Y | Y `GET /debts` | Y `GET /v1/debts` | Y `list_debts` | none | |
| Create settlement request | Y | Y | Y | Y `request_settlement` | none | |
| Batch settlement requests | Y | Y `POST /debts/settlement-requests/batch` | N | N | v1 route + MCP `request_settlements_batch` | S |
| Approval preview | Y | Y | Y | N | MCP `preview_settlement_approval` | S |
| Approve | Y | Y | Y | N (owner now requires) | MCP `approve_settlement` | S |
| Batch approve | Y | Y | N | N | v1 route + MCP `approve_settlements_batch` | S |
| Reject | Y | Y | Y | N | MCP `reject_settlement` | S |
| Direct settle | Y | Y | N | N | v1 `POST /v1/debts/:id/settle` + MCP `settle_debt_directly` | S |
| Delete = hide settlement | Y | Y | Y | Y `delete_settlement` | semantics change only | S |
| Request / approve / reject / cancel reversal, list attempts | new | new | new | new | built in this change | L (core) |
| List / get shared expenses | Y | Y | Y | Y `list_shared_expenses` | none | |
| Create shared expense | Y | Y | Y | Y | none | |
| Update shared expense (title, amount, participants add/remove, shares) | Y `PUT /shared-expenses/:id` | Y | N | N | v1 `PUT /v1/shared-expenses/:id` + MCP `update_shared_expense` over `updateSharedExpenseSchema` | M |
| Accept / reject a share | Y | Y | Y | Y | none | |
| Delete shared expense | Y | Y | Y | Y | none | |
| Unshare / share an existing transaction, add or remove participants through the transaction | Y | Y `PUT /transactions/:id` | Y `PUT /v1/transactions/:id` | Y `update_transaction` | none (verify in parity test that `sharedExpense` is accepted on all) | |
| Add group member (feeds participant choice) | Y | Y | Y | Y | none | |
| Create group category (used by sharing) | Y | Y | Y | Y | none | |
| Read group categories used by sharing | Y | Y | Y `GET /v1/groups/:id` | Y `list_groups` id | verify returned shape in parity test | S (test only) |
| Block / unblock / list blocks | Y | Y | Y | Y | none | |
| Notifications list, mark read, mark all read, unread count | Y | Y | Y | Y | none | |
| Group delete | Y | Y | N | N | out of Debts/Transactions scope; documented exception, separate INTENT candidate | S |

## Transactions

| Operation | Web | REST | /v1 | MCP | Gap | Size |
|---|---|---|---|---|---|---|
| List / search / summary | Y | Y | Y | Y `search_transactions`, `get_transaction_summary` | none | |
| Get one (incl. related transactions and settlements) | Y | Y | Y | Y `get_transaction` | verify related fields in parity test | S (test only) |
| Create (incl. `sharedExpense`, transfers) | Y | Y | Y | Y | none | |
| Update (incl. sharing enable/edit/disable) | Y | Y | Y | Y | none | |
| Delete | Y | Y | Y | Y | none; shares `deleteTransactionInTx` after this change | |
| Corrections history | n/a (no read surface) | n/a | n/a | n/a | audit-only data today; documented exception | |
| Relations | via get one | via get one | via get one | via `get_transaction` | none | |
| Imports review: list, pending count | Y | Y | Y (`pendingCount` in list) | Y (`pendingCount` in list) | none | |
| Imports review: edit category | Y | Y | Y | Y `update_imported_transaction` | none | |
| Import / ignore / unignore single | Y | Y | Y | Y (id arrays) | none | |
| Batch import / ignore / unignore by ids | Y | Y | Y | Y | none | |
| Batch by `filtered` selection | Y | Y | N (400 by design) | N | documented exception: unbounded set | |

## MCP `destructiveHint` per tool

| destructiveHint true | destructiveHint false (or `readOnlyHint`) |
|---|---|
| `approve_settlement`, `approve_settlements_batch`, `reject_settlement`, `settle_debt_directly`, `delete_settlement` (hide), `delete_shared_expense`, `approve_settlement_reversal`, `reject_settlement_reversal`, `cancel_settlement_reversal`, existing `remove_group_member`, `delete_transaction`, `delete_account`, `delete_category` | `preview_settlement_approval`, `list_settlement_reversals`, `list_debts`, `list_shared_expenses` (read), `request_settlement`, `request_settlements_batch`, `request_settlement_reversal`, `update_shared_expense`, `create_shared_expense`, `accept_shared_expense`, `reject_shared_expense` |

Every batch operation is capped at 50 entries on all interfaces. A debtor credential calling approve, reject or batch approve gets 404 today (the services filter `creditorUserId` in the `where`, `debts/services/settlementPlan.service.ts:59` and `:82`, `debts/services/update.service.ts` `rejectSettlement`).

## Operations that cannot or should not be exposed 1:1 (documented, never omitted)

- Browser push subscription, OAuth consent, session login/refresh/logout: tied to a browser or to the credential itself.
- `filtered` batch selection of imported transactions: unbounded blast radius for an agent credential.
- Acting as a counterparty (approve one's own request, cancel the other side's attempt): by design 404 on every interface; agents act only as the credential's user.
- Group delete: cascades membership and group data across users; not part of Debts/Transactions; follow-up INTENT.

## Summary of work

Small: 7 items (batch requests v1+MCP, batch approve v1+MCP, preview MCP, approve MCP, reject MCP, direct settle v1+MCP, two verify-only tests). Medium: 1 (shared-expense update on v1+MCP). Large: the reversal feature itself. Sequencing proposal in `tasks.md`: the parity gaps are independent of the reversal schema and can ship first (phase 2) so they can be reviewed and staged separately.
