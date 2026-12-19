## 1. Issuer on authorize error redirects
- [x] 1.1 Middleware on `/authorize` appends `iss` to error redirects
- [x] 1.2 Integration test: invalid `resource` and `plain` PKCE redirects carry `iss` once, plus `state`
- [x] 1.3 Update `docs/domains/identity/api-keys-and-oauth.md`

## 2. Verification
- [x] 2.1 typecheck, lint, oauth tests, docs:check, `openspec validate --all --strict`

## 3. Grant cleanup
- [x] 3.1 `deleteAbandonedGrants` in the oauth delete service (Prisma `deleteMany`, no raw SQL)
- [x] 3.2 Hourly scheduler started and stopped in `server.ts` beside the push and Syncfy schedulers
- [x] 3.3 Unit, scheduler and integration tests (used, tokened and recently expired grants preserved)
- [x] 3.4 Update `docs/domains/identity/api-keys-and-oauth.md`; typecheck, lint, tests, docs:check, `openspec validate --all --strict`
