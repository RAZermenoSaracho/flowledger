## 1. Pure helpers (utils)

- [x] 1.1 `debtDisplay.ts`: `pendingRequestFor(debt, viewerUserId)`, `requestCoverage(debt, request)` (full or partial, remaining), `statusLabel` update; table tests.

## 2. Workflow

- [x] 2.1 `useDebtSettlementWorkflow`: success message and error state for single and batch requests, catch rejections, invalidate `["debts"]` on error; selection ignores debts with a pending request. Hook tests (409 path refetches).

## 3. Components

- [x] 3.1 `DebtTable`: optional selection, remove header toggle; pending-request note for creditor rows.
- [x] 3.2 `PersonDebtDetail`: single select toggle in the batch bar, `<details>` per-debt form, pending request block, status and error messages. Component tests, including keyboard toggle and no 409 on a partial pending debt.
- [x] 3.3 `DebtsPage.tsx` and `layout/config/navigation.ts`: new labels, order, badges; deep-link tests for every old `tab`, `pending`, `debtId`, `settlementId`, `sharedExpenseId` combination.

## 4. Verification

- [ ] 4.1 `npm run typecheck`, `npm run lint`, `npm run test`; manual staging pass on desktop and 375px mobile (creditor and debtor accounts).
- [ ] 4.2 Sync deltas into `openspec/specs/debts-views` on archive; update `docs/DOMAIN_LOGIC.md` Debts section if wording changes.
