# Design

## Context

`settleDebtDirectly` used `prisma.$transaction` at the default isolation with a `paidAmount` compare-and-set, then ran `settleSharedExpenseIfComplete` after commit. `approveSettlement` had the same default isolation. The repository helper `runSerializable` (`apps/api/src/utils/serializableTransaction.ts`) already turns P2034 and deadlocks into a 409 and is used by hide and reversal.

## Decisions

- Use `runSerializable` for both services with the messages "The debt changed while settling; please retry" and "The debt changed while approving; please retry". Existing in-transaction guards (compare-and-set claims, 400/409 validations) stay, so deterministic losers still get their specific message.
- Pass the transaction client to `settleSharedExpenseIfComplete` so the expense status commits with the payment. The helper keeps its optional client argument because other callers use it.
- `approveBatchSettlements` needs no change: each entry already runs through `approveSettlement` and a thrown `HttpError(409)` becomes a failed entry.
- Rate lookups in `approveSettlement` stay outside the transaction, as before.

## Staging reproduction (pre-fix)

Run on staging (`:4001`, branch `razs_ai` code) on 2026-12-05 with two disposable users created through `POST /auth/register`, a 100 expense with a 40 share for the debtor, accepted by the debtor. Each round used a fresh debt.

- Race 1: two concurrent `POST /debts/:id/settle` by the creditor, 10 rounds. Every round: one `200`, one `409`.
- Race 2: concurrent `POST /debts/:id/settle` and `POST /settlements/:id/approve` of a pending 40 request, 10 rounds. Every round: settle `200`, approve `409`.
- Invariants checked in SQL after every round: `paidAmount` 40 equals the sum of approved settlement amounts (40) and the share; exactly one approved request; zero transactions created by the winning direct settle; participant status `paid`; expense status `settled`.
- Result: no double payment and no status lag was observed at default isolation. The `paidAmount` compare-and-set already prevents double application, so the risk addressed here is the missing Serializable guarantee against reversal and deletion races plus the out-of-transaction `settled` update, not a reproduced double-pay.
- Observation: after a direct settle wins, the losing pending request stays `pending` against an already paid debt (10 such rows). This is the documented behavior ("Pending requests stay pending"); approving it later fails with a 400 naming the remaining balance.
- Cleanup: both user pairs (the script ran twice) were deleted by user id in single SQL transactions; their expenses, participants, requests, transactions, notifications and sessions cascaded, and zero rows remained.
