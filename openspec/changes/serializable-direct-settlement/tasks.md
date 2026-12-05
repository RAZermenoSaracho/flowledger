# Tasks

## 1. Reproduction

- [ ] 1.1 Reproduce the races on staging with disposable users and record the result in design.md; clean up every created record.

## 2. Implementation

- [ ] 2.1 Wrap `settleDebtDirectly` and `approveSettlement` in `runSerializable` and move the `settled` update into the direct-settle transaction.
- [ ] 2.2 Update the unit tests; add an integration test racing settle/settle and settle/approve with `Promise.all`.

## 3. Documentation and verification

- [ ] 3.1 Update `docs/domains/sharing/debts-and-settlements.md` and `docs/api/rest-v1.md`.
- [ ] 3.2 Run typecheck, lint, the touched test files, `npm run docs:check` and `openspec validate --all --strict`.
