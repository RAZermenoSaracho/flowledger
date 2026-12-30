Paths: `A` = `apps/api/src`, `W` = `apps/web/src`, `S` = `packages/shared/src`. Each source change updates its sibling test. Three stacked PRs, each correct alone. Rebase on #295 and #296 first.

## 1. PR 1: money can flow back (no correction can create it yet; unilateral undo is live)

- [x] 1.1 `A/tests/integration/sharedCorrections.returns.integration.test.ts`: seeded overpaid share; request, approve, preview, direct, keep, reversal of a return, undo of own direct settle
- [x] 1.2 `A/modules/debts/utils/debtDirection.ts`: `debtPosition`, `settlementSign`
- [x] 1.3 `A/modules/debts/utils/debtCalculations.ts`: absolute outstanding, pending total by position, `participantStatus` `paid` only when equal
- [x] 1.4 `A/modules/debts/services/create.service.ts`: request by the position's debtor
- [x] 1.5 `A/modules/debts/services/update.service.ts`: signed approval, direct settle by position, `keep` note, no offset category on a return
- [x] 1.6 `A/modules/debts/services/settlementPlan.service.ts`: balance checks and offset category by sign
- [x] 1.7 `A/modules/debts/services/read.service.ts`: buckets, preview before/after
- [x] 1.8 `A/modules/debts/services/reversal.service.ts`: signed arithmetic and floor; immediate undo of own direct settle; reversal texts
- [x] 1.9 `S/schemas/debts.ts`, `A/modules/debts/controllers`, `A/modules/mcp/controllers/tools.groups.controller.ts`: `keep` on direct settle
- [x] 1.10 `W/pages/Debts/components/{DebtSettlementList,DebtTable,PersonDebtDetail,RequestReversalDialog}.tsx`, `utils`: return labels, "I got it back", "Keep it", one-step undo
- [x] 1.11 Docs `docs/domains/sharing/{debts-and-settlements,settlement-hiding-and-reversal}.md`, `docs/api/`

## 2. PR 2: correct shares by editing (PATCH)

- [ ] 2.1 `A/tests/integration/sharedCorrections.edit.integration.test.ts`: the ten-person example corrected to 5500 (owed 1600, owed back 1500, net 2000, group 5500, account -3100); undo up to the accepted amount; income floor; approve-after-lower; correction racing approval; USD to MXN (open: every case is covered except USD to MXN, which needs the #296 currency guard, not yet in this branch)
- [x] 2.2 `database/prisma/schema.prisma` + migration: `corrections Json?`
- [x] 2.3 `A/modules/shared-expenses/utils/corrections.ts` (new): append entry, accepted ceiling, consequence list and hash
- [ ] 2.4 `A/modules/shared-expenses/utils/shareGuards.ts`: drop accepted-removal, settled-immutability and paid floor for expense-origin; keep the floor for income-origin; raise up to the ceiling; currency guard skips cancelled rows (open: the currency guard comes with #296, not yet in this branch)
- [x] 2.5 `A/modules/shared-expenses/services/apply.service.ts`: cancel instead of delete for accepted/paid/requested rows (also sharing off and transfer), skip cancelled rows, restore by user, `acceptance` in the compare-and-set, notifications via `participantId`
- [x] 2.6 `A/modules/shared-expenses/services/update.service.ts`, `A/modules/transactions/services/update.service.ts`: confirmation, always Serializable for shared records, notify on date/group change
- [x] 2.7 `A/modules/debts/services/{update,settlementPlan}.service.ts`: approval up to the accepted ceiling
- [x] 2.8 `S/schemas/{transactions,sharedExpenses}.ts`: `confirm`; MCP tool schemas and descriptions ("show the user, resend only after approval")
- [x] 2.9 `W/components/ConfirmDialog.tsx` (focus Cancel, `aria-describedby`), `W/services/{transactions,sharedExpenses}.client.ts`, `W/pages/Transactions/hooks/useTransactionForm.ts` + pages: show the 409 and resend
- [x] 2.10 `W/pages/Transactions/utils/{transactionDraft,transactionDraftReducers,transactionSave,transactionValidation}.ts`, `components/TransactionSharingTab.tsx`: omit cancelled rows, unlock paid rows
- [x] 2.11 `W/utils` and `W/pages/{Debts,SharedExpenses}` displays: "Cancelled", correction history; `A/modules/notifications` push target
- [x] 2.12 Manual `paidAmount` correction: `S/schemas/sharedExpenses.ts` (today it defaults to "0": make it optional, so an omitted value never zeroes a payment), `shared-expenses/utils/sharingInput.ts`, `apply.service.ts`, one input in `TransactionSharingTab.tsx`, integration case
- [x] 2.14 Manual rows with money owed back (creditor or debtor null): the owner records the return, keeps it or corrects the paid amount
- [x] 2.15 `A/modules/shared-expenses/utils/shareGuards.ts`: no transaction type change while a settlement that is not reversed exists, with a message saying what to do
- [x] 2.13 Responsive suite: long consequence list at 320 px; docs `shared-expenses.md`, `docs/api/`

## 3. Delete cancels by default (ships with PR 2; column approved by the owner)

- [x] 3.0 `database/prisma/schema.prisma` + migration `SharedExpense.originDate` (no data statement); write it only in `deleteTransactionInTx`; `shared-expenses/utils/sharedExpenseOrigin.ts` returns the live date or the stored one; `A/modules/reports` share and budget helpers date detached shares by it and disclose amounts with no date (API + web notice); "Date unknown" on the shared expense. Tests: date corrected then removed, unknown date, reconciliation totals

- [x] 3.1 `A/tests/integration/sharedCorrections.delete.integration.test.ts`: the ten-person example deleted (owed 0, owed back 3400, net 0, group 0, account +2400, other accounts unchanged); keep mode; income-origin; stale hash
- [x] 3.2 `A/modules/transactions/services/delete.service.ts` + controller: `shares`, `confirm` (`deleteTransactionInTx` unchanged)
- [x] 3.3 `A/modules/shared-expenses/services/delete.service.ts` + controller, `apply.service.ts` `removeSharedExpense`: cancel and keep, remove only when nothing was accepted or paid; open reversals stay
- [x] 3.4 `A/modules/mcp/controllers/{tools.writes,tools.groups}.controller.ts`, `S` schemas: same parameters
- [x] 3.5 `W/pages/Transactions/components/DeleteTransactionDialog.tsx`, `TransactionsPage.tsx`, `TransactionDetailPage.tsx`, `W/pages/SharedExpenses` delete hook and page; the dialog says the delete cannot be restored
- [x] 3.6 Update the old expectations in `recordIndependence`, `sharedRecordDeletion`, `settledAllocations`, `sharingConsent` integration tests
- [ ] 3.7 Docs; manual reconciliation steps from the task, both outcomes, on staging

## 4. Each PR

- [ ] 4.1 Touched tests, typecheck, lint, docs:check, `openspec validate --all --strict`, code and security review
