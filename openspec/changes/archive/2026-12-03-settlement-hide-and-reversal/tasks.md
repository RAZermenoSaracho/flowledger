Implement in this order; tick each box when done. Each source file gets its test beside it (see `docs/TESTING.md`). Docker integration tests need the Vagrant Docker setup.

## 1. Shared contracts first (`packages/shared`)

- [x] 1.1 Zod schemas: `requestSettlementReversalSchema` (`{ removeMyTransaction: boolean }`, required), `settlementReversalParamsSchema`, `settlementReversalsQuerySchema`, `approveSettlementReversalSchema` (`ownTransactionUpdatedAt` required with consent), `.max(50)` on `batchSettlementApprovalSchema` and `batchSettlementRequestSchema`; response types; schema tests.
- [x] 1.2 `NotificationType` additions (shared and web display types), `SettlementStatus` `reversed` in shared types; MCP tool input schemas in `schemas/mcp.ts` for every tool in section 9; tests.

## 2. Parity gaps independent of the schema (shippable first)

- [x] 2.1 (S) `/v1` routes: `POST /v1/debts/settlement-requests/batch`, `POST /v1/settlements/approve/batch`, `POST /v1/debts/:id/settle` (audits `settlement.requestBatch`, `settlement.approveBatch`, `debt.settle`; `write`).
- [x] 2.2 (S) MCP tools: `preview_settlement_approval` (read), `approve_settlement`, `reject_settlement`, `approve_settlements_batch`, `request_settlements_batch`, `settle_debt_directly` (write; `destructiveHint` where money or ledger entries change; descriptions state the effect on the counterparty and ledger and tell the assistant to confirm). Overrides the #202 decision of no MCP approve.
- [x] 2.3 (M) `PUT /v1/shared-expenses/:id` (audit `sharedExpense.update`) and MCP `update_shared_expense` over `updateSharedExpenseSchema`; per-participant errors preserved.
- [x] 2.4 Update `v1.groups.routes.ts` route count/comment, the stale comment at `tools.groups.controller.ts:104` ("no tool to approve or reject settlements..."), tool counts in tests, `docs/PUBLIC_API.md` (remove the "not available" sentence for these).
- [x] 2.5 Parity tests for the matrix rows: for each operation a write credential works on `/v1` and MCP, a read credential gets 403 / tool absent, user A's credential gets 404 on user B's resource, and a debtor credential calling approve, reject or batch approve gets 404 (the services scope by `creditorUserId`); batch approve and batch request over 50 entries are rejected on every interface (Docker integration, one parameterized file per module).
- [x] 2.6 Verify-only parity tests: `sharedExpense` accepted by transaction create/update on every interface; group categories readable via `/v1` and MCP; related fields on `get_transaction`.

## 3. Schema and migration

- [x] 3.1 `schema.prisma`: `SettlementStatus.reversed`; `NotificationType` four values; enums `SettlementReversalStatus`, `SettlementReversalOutcome`, `SettlementReversalKeepReason`; `SettlementRequest.hiddenByDebtorAt/hiddenByCreditorAt` and `reversals`; model `SettlementReversal` (D4); User relations.
- [x] 3.2 `npm run prisma:migrate` generates one additive migration (no hand-written SQL, no backfill, no reset; no new enum value is used in the same migration that adds it); `npm run prisma:generate`; review the generated SQL.

## 4. API: hide

- [x] 4.1 `debts/utils/settlementVisibility.ts` (`withoutHiddenSettlements`, `visibleToWhere`) and `projectDebtForViewer`; table tests, plus a test that no service uses `withSettlementPrivacy` without it.
- [x] 4.2 `debts/services/hide.service.ts` replaces `delete.service.ts` per D1 (idempotent, 404 non-party, 409 pending or open reversal, no balance/transaction writes, no notification); update `delete.controller.ts` copy; unit tests (including "nothing but the caller's column changes").
- [x] 4.3 Apply the projection in `listDebts` (both the debt include and the `approvedSettlementRequests` query), request, approve and hide responses; `/v1` and MCP read the same service.

## 5. API: reversal

- [x] 5.1 `transactions/services/delete.service.ts`: extract `deleteTransactionInTx`; existing tests stay green plus a direct test.
- [x] 5.2 `debts/utils/reversalVerification.ts` / service `verifyReversalTransaction` (D8) and reason ordering; table-driven unit tests for every keep reason (including `modified_after_consent` after a notes-only edit, and the relation check skipped when the counterpart id is null) and for `already_deleted` and `not_applicable`.
- [x] 5.3 `debts/services/reversal.service.ts`: `requestSettlementReversal` (D5), `rejectSettlementReversal`, `cancelSettlementReversal` (D6), `approveSettlementReversal` (D7, verify-both-then-delete), `listSettlementReversals` (D11); unit tests for every branch and rollback.
- [x] 5.4 `shared-expenses/services/apply.service.ts`: `voidOpenReversals` in `removeSharedExpense`; unit test (delete, unshare and transfer-flip all void open attempts).
- [x] 5.5 Notification creators and text (D12), `notificationTarget.ts` on web; tests assert no ids in messages.
- [x] 5.6 Projection `reversalPrivacy.ts` (own-side outcome only) and `GET /debts` additions (`reversals`, `reversalRequests`); tests.
- [x] 5.7 Share edit guards: add a test that a share whose payment was reversed is editable and removable again (no guard change expected).

## 6. Routes and tools for reversal

- [x] 6.1 REST controllers and routes (`settlementsRouter` plus new `settlementReversalsRouter` mounted at `/settlement-reversals` in `server.ts`).
- [x] 6.2 `/v1` routes with audits and scopes per D14.
- [x] 6.3 MCP tools `request_settlement_reversal`, `approve_settlement_reversal`, `reject_settlement_reversal`, `cancel_settlement_reversal`, `list_settlement_reversals`; `delete_settlement` description rewritten for hide semantics (no longer notifies, never reopens).

## 7. Web

- [x] 7.1 `debts.client.ts` calls and `types/debts.types.ts`; hooks `useRequestReversal`, `useReversalDecision`, `useReversalPreview`; `useDeleteSettlement` becomes hide.
- [x] 7.2 `DebtSettlementList`: Hide for both parties with new copy, Request reversal action, Reversed badge, attempt timeline; hide copy tests.
- [x] 7.3 Request dialog showing the user's own transaction from existing data with a consent checkbox (the shown `updatedAt` is sent with the consent); component tests.
- [x] 7.4 Pending reversal card in the awaiting-approval tab (counterparty approve/reject with checkbox and own transaction; requester cancel); result panel for outcomes; component tests and an msw integration test for the whole flow.
- [x] 7.5 `useDebtSettlementWorkflow` and notification routing for the four new types.
- [x] 7.6 Separate Settlement Requests and Reversal Requests tabs with sub-tabs, a page-level persistent reversal feedback banner (409 handling, double-submit guard), `reversedSettlementDebts` read field and Reversed settlements section in Settled History, legacy `tab=pending` redirect, notification/push/navigation links, responsive coverage and tests.

## 8. Docs

- [x] 8.1 `docs/DOMAIN_LOGIC.md`, `docs/DATA_MODEL.md` (including that deleting a user removes their reversal audit rows, pre-production policy), `docs/PUBLIC_API.md` (route table, MCP list and counts, exceptions, and a note that audit ops `settlement.delete` and `mcp.delete_settlement` now mean hide); fix the sentences made false by `shared-record-deletion` (settlement delete reopens the debt).

## 9. Docker integration tests (cross-cutting)

- [x] 9.1 Hide: both parties; balances, `paidAmount`, transactions and relations unchanged; counterparty still sees the row; no notification; repeat is idempotent; new payment request on the settled debt still refused; stranger 404.
- [x] 9.2 Reversal happy paths: with and without consent per side, direct settlement, partial settlement, expense reopened, `paidAmount` restored, new payment request possible afterwards.
- [x] 9.3 Keep paths: edited transaction (correction row), notes-only edit after consent (`modified_after_consent`), category changed, shared expense attached, relation missing with both ids set, not consented; the other side still removed; messages actionable. Other side deleted first: this side is still removed when everything else verifies (relation check skipped, counterpart id null).
- [x] 9.4 Concurrency per D13 (request/request, approve/approve, approve/cancel, approve/hide, approve vs payment approval, approve vs expense delete, asserting an `approved` attempt never points at a deleted settlement and the loser gets 404 or 409).
- [x] 9.5 Isolation and consent: stranger 404 on every route; requester cannot approve own attempt; counterparty cannot cancel; requester consent honoured and cleared only by cancel; counterparty consent required for the counterparty's own transaction; the other user's transaction is never removed without a stored consent.
- [x] 9.6 Audit survival: after the owner deletes the expense, the attempt rows remain with `settlementRequestId` null and correct snapshots, open attempts become `voided`, `GET /settlement-reversals` still lists them for both parties; deleting a user cascades only their evidence.
- [x] 9.7 Invariant: a reversal request clears both hide flags, so an open attempt never coexists with a hidden row (including a hide attempted right after the request: 409). Hidden row and reversal request becomes visible to the counterparty; reversed rows appear in history; reversed share editable.
- [x] 9.8 Parity tests for every new reversal route/tool (read key 403, user B 404, audit names `/v1` and `mcp.*`, tool annotations).
- [x] 9.9 `npm run typecheck`, `npm run lint`, `npm run test`.

## 10. Staging and archive

- [x] 10.1 Owner staging checklist (hide, reversal both outcomes, parity via an MCP client) before any production deploy.
- [x] 10.2 Archive order: archive `shared-record-deletion` and `settlement-transaction-integrity` first, then this change, so the MODIFIED/REMOVED deltas find their requirements; sync deltas into `openspec/specs/`.

## Sequencing note for the orchestrator

Phases 2 (parity gaps) and 3 to 9 (hide, reversal) are independent after phase 1. Phase 2 is small-to-medium and can be a first PR; hide (4) can ship before reversal (5 to 7) if staged, since it needs only the two columns. Largest items: 5.3 (reversal service), 7.4 (web card and flow), 9.3/9.4 (matrix tests).
