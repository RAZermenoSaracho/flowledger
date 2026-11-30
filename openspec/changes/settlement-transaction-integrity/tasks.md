Plan only. Not implemented. Land #197 and #204 first (design D10); tick boxes as work completes.

## 1. Shared contracts
- [ ] 1.1 `packages/shared`: preview query schema, preview response type, batch result type, with schema tests.

## 2. API: planning and atomic approval
- [ ] 2.1 `debts/services/settlementPlan.service.ts` (`planSettlementApproval`) extracted from `approveSettlement`; add debtor-category validation and side-attributed errors; unit tests.
- [ ] 2.2 `approveSettlement` = FX lookups before the tx, then plan + writes in one tx, with the inline shared-expense `settled` update and no post-commit step; rebase onto #197 messages. Unit tests: rollback on each failing step, settled-in-tx, debtor category archived, debtor account archived.
- [ ] 2.3 Already-approved retry returns 409 (distinct from missing 404); unit test.
- [ ] 2.4 `approveBatchSettlements` returns per-entry results and continues after failure; update controller test.
- [ ] 2.5 `publicSettlementRequest` projection applied in `listDebts`, `debtInclude` consumers, request and approve responses; privacy tests.

## 3. API: preview and routes
- [ ] 3.1 `readSettlementApprovalPreview` service (plan, no writes), controller, `GET /settlements/:id/approval-preview`; creditor-only 404 for others.
- [ ] 3.2 `/v1` `GET /v1/settlements/:id/approval-preview` (`read`); update `docs/PUBLIC_API.md` and the route count.

## 4. Web
- [ ] 4.1 `debts.client.ts` preview call and types; `useSettlementApprovalPreview` hook with tests.
- [ ] 4.2 `ApprovalActions.tsx`: disclosure, preview panel, blockers, confirm label, 409 handling; component tests.
- [ ] 4.3 Request form disclosure for the debtor; batch result display; tests.

## 5. Cross-cutting tests (Docker integration)
- [ ] 5.1 Concurrent approve vs approve, approve vs direct settle: one winner, two Transactions, 409 for the loser.
- [ ] 5.2 Forced mid-approval failure rolls back all writes (including notification).
- [ ] 5.3 Preview privacy and ownership (debtor and stranger 404, no counterparty fields) and preview/approve parity.
- [ ] 5.4 REST vs `/v1` parity, audit name, read-key scope for preview, write-key for approve.
- [ ] 5.5 Direct settle creates no Transactions and keeps `settlement_payment_registration_needed`.
- [ ] 5.6 `npm run typecheck`, `npm run lint`, `npm run test`.

## 6. Docs and staging
- [ ] 6.1 `docs/DOMAIN_LOGIC.md` (approval flow, request-based vs direct settle), `docs/PUBLIC_API.md`.
- [ ] 6.2 Run the staging checklist from Odoo #202 and record results; no production deploy without owner acceptance.

## 7. Archive
- [ ] 7.1 Sync deltas into `openspec/specs/` on archive.
