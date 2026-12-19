## 1. Dependency
- [ ] 1.1 Bump zod to `^4.6.7` in `packages/shared` and `apps/api`; regenerate the lockfile so one zod copy remains; `npm ls zod --all` and `npm audit` show no zod advisory

## 2. Source fixes
- [ ] 2.1 `errorMap` to `error` in `notificationModels.ts`; `optionalArraySchema` typing in `common.ts`
- [ ] 2.2 Default-free bases for `updateAccountSchema`, `updateSharedExpenseSchema`, `listSettlementReversalsToolSchema` and the update tool shapes
- [ ] 2.3 `create_notification_model` tool `code` without default
- [ ] 2.4 `manualPricedAt` string-in, `Date`-out so `tools/list` succeeds
- [ ] 2.5 `tools.user.controller.ts` uses `.shape`

## 3. Tests
- [ ] 3.1 Update schemas return `{}` for `{}`; REST `PATCH /accounts/:id` does not change currency or balance
- [ ] 3.2 `create_notification_model` with `rules` only; `tools/list` via in-memory client; tool JSON schema snapshot
- [ ] 3.3 `errorHandler` and MCP `fail` keep the `flatten()` shape; datetime and integer boundaries; oversized `array().max(n)` rejected with one issue
- [ ] 3.4 Fix tests broken by wording or typing (shared 3, api about 13, web 1)

## 4. Docs and verification
- [ ] 4.1 Update `docs/api/` and `docs/architecture/security.md`
- [ ] 4.2 typecheck, lint, shared/api/web tests, Docker-backed integration tests, docs:check, `openspec validate --all --strict`
