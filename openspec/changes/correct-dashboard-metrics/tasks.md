## 1. Shared pieces

- [ ] 1.1 Move `useFinancialOverview` to `apps/web/src/hooks/` and `DISCLOSURE_TEXT` to `apps/web/src/utils/`, with their tests; Profile section behaviour unchanged
- [ ] 1.2 Add optional `timeZone` to `ReportQuery`

## 2. Dashboard

- [ ] 2.1 Request the summary for the current local month; label the period and the conversion; use the response currency
- [ ] 2.2 Replace "Current balance" with "Net worth (estimate)" including partial, awaiting-acceptance, disclosure and error states
- [ ] 2.3 Chart `reportIncome`/`reportExpenses`
- [ ] 2.4 Per-block loading and error states (summary, net worth, cashflow, recent activity); remove the zero fallback
- [ ] 2.5 Include `financial-overview` wherever transaction mutations invalidate `summary` if the query client caches it across navigation

## 3. Tests and docs

- [ ] 3.1 Dashboard tests that fail before the change: month bounds and `timeZone` sent, no zeros while loading or on error, net worth shown and partial labelled, net-expense series
- [ ] 3.2 Responsive suite passes for `/` at 320, 375 and desktop; give the financial overview fixture a partial result with a long name
- [ ] 3.3 Update `docs/domains/reports.md` (Dashboard figures, meaning of `currentBalance`) and the report row in `docs/api/rest-v1.md`

## 4. Verify

- [ ] 4.1 Web tests, `npm run typecheck`, `npm run lint`, `npm run docs:check`, `openspec validate --all --strict`
