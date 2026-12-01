Status: DRAFT, awaiting owner approval of the plan (Odoo #197, owner decisions in chatter 2694, 2695, 2710 of 2026-11-30). Not implemented. Supersedes the settlement-delete semantics of `shared-record-deletion` (D5 and the "creditor can delete an applied settlement" requirement); the rest of that change (direct-settle row, shared-expense delete) is kept.

## Why

Manual test 197-01 showed that deleting an approved settlement reopens the debt. The owner no longer accepts that. Deleting must only hide the settlement from the caller's history, and undoing a payment must be a separate, explicit, two-party workflow with a complete audit history, safe handling of the automatic settlement transactions, and the same reach for agents as for the web UI.

Principle (unchanged): `Transaction` rows are the only money movements. `SettlementRequest` and `paidAmount` are debt history. The single new exception is a reversal the owner of a transaction explicitly consented to, which removes only that owner's own automatic settlement transaction, through the existing delete path and with its `TransactionCorrection(delete)` audit row.

## What Changes

- **Delete = hide, per user.** `DELETE /settlements/:id` (route, `/v1` route and MCP `delete_settlement` names kept) sets the caller's `hiddenByDebtorAt` / `hiddenByCreditorAt`. Nothing else changes: not the debt, `paidAmount`, status, transactions or balances, and no notification. Both parties may hide; a settled debt stays settled and takes no new payment request.
- **Two-party reversal.** Either party requests a reversal of an applied approved settlement, the counterparty approves or rejects, the requester may cancel while open. Nothing financial changes before approval. Approval, in one Serializable transaction, sets the settlement `reversed`, restores the outstanding balance (`paidAmount` CAS and participant status), reopens a settled expense and removes each side's own automatic transaction only where verified and consented.
- **Complete audit history.** New `SettlementReversal` model, one row per attempt (requested, approved, rejected, cancelled, or voided when the shared expense is deleted), with actor, timestamps, per-side consent and per-side transaction outcome. It carries plain-value snapshots (amount, currency, parties, expense id and title) and a nullable `SetNull` link to the settlement, so the evidence survives deletion of the shared expense. At most one open attempt per settlement is enforced by a unique `openSlot` column, not a raw-SQL index.
- **Notifications** for a reversal request and for each outcome (four additive `NotificationType` values), without internal ids in the text.
- **Privacy and visibility.** The hide filter applies at the query/projection boundary after balance math (never inside `withSettlementPrivacy`); a reversal request makes the row visible to the counterparty even if hidden; history includes `reversed` rows; a reversed share is editable again; the requester's request-time consent stays valid unless they cancel.
- **Full interface parity.** New reversal operations ship on web, REST, `/v1` and MCP (including MCP approve, which overrides the #202 decision of no MCP approve). The same change closes the existing Debts and Transactions parity gaps (see `parity-matrix.md`): settlement approve/reject/approval-preview/batch, batch requests and direct settle on `/v1` and MCP, and shared-expense update on `/v1` and MCP. Every gap goes through the existing shared service with no privileged path; an agent only ever acts as the credential's own user.
- **Docs.** `docs/DOMAIN_LOGIC.md`, `docs/DATA_MODEL.md`, `docs/PUBLIC_API.md`.

## Capabilities

### New Capabilities
- `settlement-reversal`: hide, two-party reversal, audit history, transaction removal rules, notifications, privacy.
- `interface-parity`: every Debts and Transactions operation is reachable on web, REST, `/v1` and MCP with identical authorization; documented exceptions.

### Modified Capabilities
- `financial-record-independence`: the settlement-delete requirement is replaced by hide; the "never touches transactions" requirement gains the consented-reversal exception.
- `debts-views`: reversal UI, Reversed badge, Hide copy.
- `mcp-group-tools`: the tool set gains approve/reject/preview/reversal/batch/direct/update tools.
- `public-rest-api`: new `/v1` routes.

## Split recommendation

Keep the shared-expense deletion inside #197. It is already implemented and auto-verified on staging under `shared-record-deletion`, but it is coupled to this change in two ways: deleting an expense must void open reversal attempts and is the reason the audit model keeps snapshots instead of cascading, and hide/reversal semantics define what the expense-delete notification and "never destroys another user's records" text may promise. A separate INTENT would add fragmentation and an ordering dependency for no independent value. Revisit only if the owner wants to release shared-expense deletion to production before reversal; it can then ship as it is on staging today.

## Non-goals

- Soft delete on `Transaction`; offsetting entries; reversing anything other than an applied approved settlement.
- A hide for pending requests (reject or cancel them instead); a global (both-party) hide; un-hide UI beyond the reversal-request side effect (a follow-up if wanted).
- Backfill or data reset. Existing approved rows remain valid and become hideable and reversible; the pre-production policy applies.
- Group delete on `/v1` and MCP (outside Debts and Transactions; see parity matrix).
- Acting on behalf of a counterparty, on any interface.

## Impact

`database/prisma/schema.prisma` and one additive migration; `apps/api` debts (new reversal services, hide service, projection helper, settlement-plan reuse), transactions (`deleteTransactionInTx` extraction), shared-expenses (`removeSharedExpense` voids open attempts), notifications types, `v1` and MCP routes/tools; `packages/shared` schemas, `mcp.ts` tool schemas, `NotificationType`; `apps/web` Debts pages, clients, hooks, `notificationTarget.ts`; docs. No new dependency.

## Acceptance criteria (verifiable on staging)

- Hide: after the creditor hides an approved settlement, the debt, `paidAmount`, both users' transactions and balances are unchanged, the debtor still sees the row, a new payment request on the settled debt is still refused, and no notification is created.
- Reversal: nothing changes until approval; reject and cancel leave the settlement approved; approval makes the outstanding amount reappear, sets the row `reversed`, and removes exactly the consenting side's verified transaction; a modified or unconsented transaction is kept with an actionable message; every attempt is listed in the audit history with actor and timestamps and survives deleting the shared expense.
- Concurrency: two simultaneous requests, approve vs approve, approve vs cancel and approve vs hide produce exactly one winner, one 409, and no inconsistent `paidAmount`.
- Parity: for every row of `parity-matrix.md`, a write credential on `/v1` and MCP performs the operation, a read credential cannot (403 / tool absent), and a credential of user A can never act as user B (404).
