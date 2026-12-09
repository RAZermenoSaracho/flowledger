# Tasks

## 1. Reproduction

- [x] 1.1 Reproduce the races on staging with disposable users and record the result in design.md; clean up every created record.

## 2. Implementation

- [x] 2.1 Wrap `settleDebtDirectly` and `approveSettlement` in `runSerializable` in `update.service.ts` and move the `settled` update into the direct-settle transaction.
- [x] 2.2 Update the unit tests for the changed services.
- [x] 2.3 Add an integration test racing settle/settle and settle/approve with `Promise.all`.

## 3. Documentation and specs

- [x] 3.1 Update `docs/api/rest-v1.md` and `docs/domains/sharing/debts-and-settlements.md`.
- [x] 3.2 Add the spec delta under `specs/`.

## 3b. Transient conflict retry

- [x] 3b.1 Retry serialization failures and deadlocks up to 3 attempts via the opt-in `runSerializable` option `{ retry: true }`, enabled only for callers that re-read everything they validate inside the transaction (direct settle, approval, shared-expense delete, transaction delete); other callers keep an immediate 409 (false-positive 409s from predicate locks failed `recordIndependence` intermittently); unit-test the retry and give-up paths.

## 4. Verification

- [x] 4.1 Run typecheck, lint, the touched test files (31 files, 291 tests passed, including the integration tests), `npm run docs:check` and `openspec validate --all --strict`.

## 5. Web entry point

- [x] 5.1 Replace the per-row "Settle directly" button with selection and a "Settle Selected" bulk action (confirmation dialog listing the debts) on the creditor's "They Owe Me" debts in the person debt detail, calling `settleDebtDirectly` once per debt, sequentially, through `useDebtSettlementWorkflow` and reporting partial failures; cover it with component, hook and util tests.
- [x] 5.2 Document the web path in `docs/domains/sharing/debts-and-settlements.md` and add the spec scenarios.

## 6. Person detail tabs and bulk settlement

- [x] 6.1 Show "They Owe Me" and "I Owe Them" as tabs (shared `Tabs`) in the person debt detail, and replace the narrow "Select" column header with a "Select all" checkbox over the selectable rows.
- [x] 6.2 Run the touched web tests, web typecheck, lint, `npm run docs:check` and `openspec validate --all --strict`.

## 7. Closure

- [x] 7.1 Right-align "Settle Selected" on desktop in the "They Owe Me" tab action bar, keeping the mobile layout and behavior unchanged.
