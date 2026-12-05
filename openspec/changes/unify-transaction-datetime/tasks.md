## Single PR

- [ ] 1.1 Prisma: nullable `User.timeZone` and migration (`database/prisma/schema.prisma`, new migration). Verify: `npm run prisma:generate`.
- [ ] 1.2 Extract the zone helpers from `accounts/utils/creditCardCycle.ts` into one `zonedTime` util (API consumers: credit cards, writes, filters; web consumer: entry, display, filters in the profile zone), with gap/overlap/noon/day-length tests; point `creditCardCycle.ts` at it (existing card tests stay green).
- [ ] 1.3 Shared: profile `timeZone` in `schemas/auth.ts`; optional `timeZone` on transaction create/update and date-filter schemas (`schemas/transactions.ts`, `reports.ts`, `common.ts`); schema tests.
- [ ] 1.4 API: `resolveEffectiveTimeZone(requestZone, user)` util plus test; profile read/update service and `/v1` and MCP profile/preferences (`update_preferences`, `get_profile`).
- [ ] 1.5 Transactions create/update: bare date becomes 12:00 local in the effective zone (also notification-model `date`); regression test that fails before the change.
- [ ] 1.6 Filters (including credit-card billing period bounds): `utils/dateRange.ts`, `reportFilters`, `mcp/utils/transactionsQuery.ts`, `importedTransactionQuery.ts` day search, report default zone (`transactionCalculations.ts`, `reports/services/read.service.ts`, `financialOverview.service.ts`) use the effective zone; update MCP tool descriptions.
- [ ] 1.7 Integration test: `/v1` and MCP bare-date create then filter and bucket in UTC-6, UTC, UTC+13 and a DST day. Needs the Docker VM.
- [ ] 1.8 Docs: `docs/api/rest-v1.md`, `docs/api/mcp.md`, identity and transactions domain pages; spec deltas validated.

- [ ] 2.1 Syncfy helper `providerDateToInstant` in `accounts/providers/syncfy/utils/`, gated on the raw payload being date-only, optional adapter method (default identity) in `provider.types.ts`, called from `transactions/services/create.service.ts`; committed Syncfy fixtures and contract tests (date-only and genuine-timestamp payloads) over the zone matrix.
- [ ] 2.2 Web: effective zone (profile zone when set, else device), default new transactions to the current local date and time, delete the noon heuristic in `utils/dateTime.ts`, show the zone indicator next to displayed date/time and under the date-time input, update `TransactionList`, detail and group views; tests in `utils/tests/dateTime.test.ts`.
- [ ] 2.3 Web: profile time zone control (initialized from the device only when null, never overwritten silently); `TransactionDetailsFields.tsx` unchanged except indicator; send `timeZone` from the clients; responsive/overflow check at 320/375/desktop; update the responsive route inventory only if a route is added.
- [ ] 2.4 Docs: `docs/integrations/syncfy.md` (date semantics and convention), transactions domain page.

## Verification

- [ ] `npm run build -w packages/shared && npm run typecheck`, `npm run lint`, relevant tests, `npm run docs:check`, `openspec validate --all --strict`, independent code review, security review for the profile/provider parts.
