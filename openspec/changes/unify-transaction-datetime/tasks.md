## PR 1: zone resolution, writes, filters (API, shared, MCP; est. 18-22 files)

- [ ] 1.1 Prisma: nullable `User.timeZone` and migration (`database/prisma/schema.prisma`, new migration). Verify: `npm run prisma:generate`.
- [ ] 1.2 Extract `apps/api/src/utils/zonedTime.ts` from `accounts/utils/creditCardCycle.ts`, with gap/overlap/noon/day-length tests in `utils/tests/zonedTime.test.ts`; point `creditCardCycle.ts` at it (existing card tests stay green).
- [ ] 1.3 Shared: profile `timeZone` in `schemas/auth.ts`; optional `timeZone` on transaction create/update and date-filter schemas (`schemas/transactions.ts`, `reports.ts`, `common.ts`); schema tests.
- [ ] 1.4 API: `resolveEffectiveTimeZone(requestZone, user)` util plus test; profile read/update service and `/v1` and MCP profile/preferences (`update_preferences`, `get_profile`).
- [ ] 1.5 Transactions create/update: bare date becomes 12:00 local in the effective zone (also notification-model `date`); regression test that fails before the change.
- [ ] 1.6 Filters: `utils/dateRange.ts`, `reportFilters`, `mcp/utils/transactionsQuery.ts`, `importedTransactionQuery.ts` day search, report default zone (`transactionCalculations.ts`, `reports/services/read.service.ts`, `financialOverview.service.ts`) use the effective zone; update MCP tool descriptions.
- [ ] 1.7 Integration test: `/v1` and MCP bare-date create then filter and bucket in UTC-6, UTC, UTC+13 and a DST day. Needs the Docker VM.
- [ ] 1.8 Docs: `docs/api/rest-v1.md`, `docs/api/mcp.md`, identity and transactions domain pages; spec deltas validated.

## PR 2: Syncfy mapping and web (est. 12-15 files)

- [ ] 2.1 Syncfy helper `providerDateToInstant` in `accounts/providers/syncfy/utils/`, optional adapter method (default identity) in `provider.types.ts`, called from `transactions/services/create.service.ts:171`; committed Syncfy fixtures and contract tests over the zone matrix.
- [ ] 2.2 Web: delete the noon heuristic in `utils/dateTime.ts`, show zone indicator, update `TransactionList`, detail and group views; tests in `utils/tests/dateTime.test.ts`.
- [ ] 2.3 Web: profile time zone control (default from device on first session when null); `TransactionDetailsFields.tsx` unchanged except indicator; send `timeZone` from the clients; responsive/overflow check at 320/375/desktop; update the responsive route inventory only if a route is added.
- [ ] 2.4 Docs: `docs/integrations/syncfy.md` (date semantics and convention), transactions domain page.

## PR 3 (only if the owner approves L2): legacy rows

- [ ] 3.1 Read-only count of candidate rows on staging, then production, per user; report to the owner.
- [ ] 3.2 Owner approves the exact operation (reset or rewrite, scope, zone per user); execute with the backup and fingerprint protocol from CLAUDE.local.md section 7. No code is added to the repo for this beyond a runbook note if the owner wants one.

## Verification (every PR)

- [ ] `npm run build -w packages/shared && npm run typecheck`, `npm run lint`, relevant tests, `npm run docs:check`, `openspec validate --all --strict`, independent code review, security review for the profile/provider parts.
