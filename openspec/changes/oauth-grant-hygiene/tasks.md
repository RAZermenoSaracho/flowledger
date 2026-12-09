## 1. Issuer on authorize error redirects
- [x] 1.1 Middleware on `/authorize` appends `iss` to error redirects
- [x] 1.2 Integration test: invalid `resource` and `plain` PKCE redirects carry `iss` once, plus `state`
- [x] 1.3 Update `docs/domains/identity/api-keys-and-oauth.md`

## 2. Verification
- [x] 2.1 typecheck, lint, oauth tests, docs:check, `openspec validate --all --strict`

## 3. Grant cleanup
- [ ] 3.1 Pending owner decision (not implemented here)
