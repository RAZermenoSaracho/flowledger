## Why

The Debts "awaiting acceptance" invitation row hardcodes expense wording. For an income-origin share the owner owes the participant (backend `getDebtDirection` is correct), yet the participant reads "asks you to cover" and the owner reads "owes you". Display-only defect (Odoo #233).

## What Changes

- The invitation summary line follows the origin transaction type and the viewer's role.
- Expense wording is unchanged; income and unknown-origin get direction-correct or neutral wording.
- No backend, schema or data change.

## Impact

- `apps/web/src/pages/Debts/` (helper in `debtDisplay.ts`, `AwaitingAcceptanceTab.tsx`), `docs/domains/sharing/`.
