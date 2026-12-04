## Findings

- **A.** `DebtTable` renders checkboxes and a header Select All for both tables; only "I Owe Them" feeds an action (`PersonDebtDetail` batch "Request Selected" through `submitBatchSettlement`). "They Owe Me" passes no `renderAction`, so its selection drives nothing. The creditor can only approve or reject in Settlement Requests, "Awaiting my approval". "I Owe Them" has the table-header toggle plus a separate Select All / Clear Selection pair in the batch bar.
- **B.** `renderAction` renders the full form per row.
- **C.** `createSettlementRequest` allows one pending request per (debt, debtor, creditor) and returns 409 otherwise; it also checks `amount <= outstanding - pending`. Web `availableSettlementAmount` only hides the form at zero, so a partial pending request leaves a form that is guaranteed to 409. `submitSettlement` uses `mutateAsync` without handling the rejection, so errors are not displayed. The debts payload already exposes `pendingSettlementAmount`, `outstandingAmount` and `settlementRequests[]` (status, amount, createdAt, debtorUserId) per debt, so no API change is needed.
- **D.** Pending request for the viewer: `debt.settlementRequests.find(r => r.status === "pending" && r.debtorUserId === viewer)`. Full coverage means `request.amount == outstandingAmount`; remaining = outstanding - request.amount (`utils/money`).
- **E.** Tabs live in `DebtsPage.tsx` `debtsTabs` and are mirrored in `layout/config/navigation.ts` (mobile drawer); `notificationTarget.ts` and in-app links use only the ids (`balances`, `pending`, `settled`, `awaiting`, `sharedExpenses`) and `pending=byMe|forMe`.

## Decisions

1. **Tabs.** Keep ids and params; change label and order (lifecycle): Share Invitations (`awaiting`), Outstanding Balances (`balances`, still the default), Settlement Requests (`pending`), Settled History (`settled`), Shared Expenses (`sharedExpenses`). Counts as `Tabs` badges on Share Invitations and Settlement Requests. Tab labels in `navigation.ts` updated to match. Empty states name the next step.
2. **Creditor view.** `DebtTable` drops selection for lists without a bulk action (selection props become optional; no checkbox column when absent). "They Owe Me" rows show a pending-request note ("Awaiting your approval") linking to `?tab=pending&pending=forMe&settlementId=<id>`.
3. **Debtor selection.** One toggle in the batch bar replaces both pairs. Only debts without a pending request are selectable; the table header toggle is removed.
4. **Collapsible form.** Native `<details>` (keyboard and screen-reader accessible, no new component; precedent `CreditCardPeriodsTable.tsx`). Summary: "Request settlement" plus "up to X". A debt with a pending request renders a status block instead: "Requested X on <date> - awaiting <creditor> approval", "Covers all of the outstanding balance" or "Partial: Y still outstanding after approval".
5. **Feedback.** `useDebtSettlementWorkflow` exposes the request mutations' `error` and a success message state; `PersonDebtDetail` shows `role="status"` "Request sent. Awaiting <person> approval." and `role="alert"` with the server message. On error (including 409) the `["debts"]` query is invalidated so stale state disappears. Submit handlers catch rejections. Buttons stay disabled while `isActing` (existing double-submit guard). After a failed request the form stays collapsed and the refetch may replace it with the pending view.
6. **Status labels.** `statusLabel`: "settlement pending" becomes "Request pending (partial)" or "Request pending (full)".

## Risks

- Overlaps #197 (below); sequence after #197 merges, or rebase.
- Selection ids of debts that gain a pending request are dropped from `debtSelection` on refetch.
- Batch stays sequential and non-atomic on the server; the web excludes debts with pending requests, leaving only a race window.

## Overlap with #197 (`shared-record-deletion`)

Shared files: `hooks/useDebtSettlementWorkflow.ts` (new delete mutation vs request feedback), `utils/debtDisplay.ts` (approved rows with null ids vs status labels), `components/SettlementRequestCard.tsx` and `PendingRequestsTab.tsx` (creditor delete button), `pages/Debts/DebtsPage.tsx` (unknown-param tolerance vs tab list), `services/debts.client.ts` (not touched here). #197 does not touch `navigation.ts`, `DebtTable.tsx`, `PersonDebtDetail.tsx` or `PersonDebtDetailPage.tsx`.
