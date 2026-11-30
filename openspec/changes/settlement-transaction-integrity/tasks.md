APPROVED. #197 and #204 merged into this branch; API and web phases implemented. Staging checklist (6.2) still to run by the owner.

## 1. Shared contracts
- [x] 1.1 `packages/shared`: preview query schema, preview response type, batch result type, with schema tests.

## 2. API: planning and atomic approval
- [x] 2.1 `debts/services/settlementPlan.service.ts` (`planSettlementApproval`) extracted from `approveSettlement`; add debtor-category validation and side-attributed errors; unit tests.
- [x] 2.2 `approveSettlement` = FX lookups before the tx, then plan + writes in one tx, with the inline shared-expense `settled` update and no post-commit step; rebase onto #197 messages. Unit tests: rollback on each failing step, settled-in-tx, debtor category archived, debtor account archived.
- [x] 2.3 Already-approved retry returns 409 (distinct from missing 404); unit test.
- [x] 2.4 `approveBatchSettlements` returns per-entry results and continues after failure; update controller test.
- [x] 2.5 `publicSettlementRequest` projection applied in `listDebts`, `debtInclude` consumers, request and approve responses; privacy tests.

## 3. API: preview and routes
- [x] 3.1 `readSettlementApprovalPreview` service (plan, no writes), controller, `GET /settlements/:id/approval-preview`; creditor-only 404 for others.
- [x] 3.2 `/v1` `GET /v1/settlements/:id/approval-preview` (`read`); update `docs/PUBLIC_API.md` and the route count.

## 4. Web
- [x] 4.1 `debts.client.ts` preview call and types; `useSettlementApprovalPreview` hook with tests.
- [x] 4.2 `ApprovalActions.tsx`: disclosure, preview panel, blockers, confirm label, 409 handling; component tests.
- [x] 4.3 Request form: simple explanation of the automatic transactions and amounts (no full preview); batch result display; tests.
- [x] 4.4 Direct-settle notice: tell the relevant user to record the transaction in their own ledger without implying balances changed; tests.

## 5. Cross-cutting tests (Docker integration)
- [x] 5.1 Concurrent approve vs approve, approve vs direct settle: one winner, two Transactions, 409 for the loser.
- [x] 5.2 Forced mid-approval failure rolls back all writes (including notification).
- [x] 5.3 Preview privacy and ownership (debtor and stranger 404, no counterparty fields) and preview/approve parity.
- [x] 5.4 REST vs `/v1` parity, audit name, read-key scope for preview, write-key for approve.
- [x] 5.5 Direct settle creates no Transactions and keeps `settlement_payment_registration_needed`.
- [x] 5.6 `npm run typecheck`, `npm run lint`, `npm run test`.

## 6. Docs and staging
- [x] 6.1 `docs/DOMAIN_LOGIC.md` (approval flow, request-based vs direct settle), `docs/PUBLIC_API.md`.
- [ ] 6.2 Run the staging checklist from Odoo #202 and record results; no production deploy without owner acceptance.

## 7. Archive
- [ ] 7.1 Sync deltas into `openspec/specs/` on archive.
