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

## 4. Verification

- [x] 4.1 Run typecheck, lint, the touched test files (31 files, 291 tests passed, including the integration tests), `npm run docs:check` and `openspec validate --all --strict`.
