# Proposal

## Why

Banks allocate transactions around a closing date differently from FlowLedger, so the calculated amount to avoid interest for a closed card period can differ from the bank's statement, and the user cannot say what the bank actually asks for (task #236). Status, reminders, the Pay amount and the interest estimate then follow the wrong figure.

## What Changes

- The card owner can enter, replace and reset the **bank-reported amount required to avoid interest** of any closed billing period. It is not the minimum payment.
- That amount replaces the calculated closing debt as the period's obligation: remaining, status, estimate and reminders follow it. Payments made before or after it is entered count the same way.
- The calculated closing debt is still returned and shown next to the confirmed amount, with the signed difference carried forward.
- A current-period figure is returned and shown: total debt minus the amount still required. The two always add up to the total debt.
- Nothing is added to or changed in the ledger. Balances, total debt, net worth and reports are unchanged by construction. No carry is stored or chained: later closing debts are ledger balances and already contain whatever was not paid.
- The value is stored in the existing per-period override row (one nullable column). Editing replaces it; reset removes it.
- The existing billing-period edit is extended to accept it, and is also exposed on `/v1` and MCP. This also gives `/v1` and MCP the period date edit that only the web has today.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `credit-card-billing`: confirmed statement amount, obligation and status formulas, current-period figure, edit endpoint.
- `credit-card-reminders`: reminders use the confirmed amount.
- `public-rest-api`: `/v1` billing-period write route.
- `mcp-personal-tools`: billing-period write tool.
- `account-form-view`: entering, marking and resetting the amount on the Credit card tab.

## Impact

- `database`: one additive nullable column on `CreditCardPeriodOverride` (no backfill, no reset).
- `apps/api`: `accounts` billing utils/types/services, `accounts/services/update.service.ts`, `notifications/services/creditCardReminders.service.ts`, `v1.routes.ts`, one MCP write tool.
- `packages/shared`: billing-period schema, `BillingPeriod` and `CreditCardBilling` types.
- `apps/web`: `pages/Accounts` Credit card tab and periods table.
- Docs: `docs/domains/accounts/credit-cards.md`, `docs/architecture/data-model.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md`, `docs/domains/notifications/README.md`.
