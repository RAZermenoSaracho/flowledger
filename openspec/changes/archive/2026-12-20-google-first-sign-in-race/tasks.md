## 1. Fix
- [x] 1.1 Unit test: identity missing, then found on re-check, email owner present, returns that user (fails before the fix)
- [x] 1.2 Re-check the identity before throwing the 409 in `createOrFindGoogleUser`
- [x] 1.3 Integration test asserts no `oauthError` redirect for concurrent first sign-ins
- [x] 1.4 Update `docs/domains/identity/authentication.md`

## 2. Verification
- [x] 2.1 Auth unit tests, `authHardening.integration.test.ts`, repeated race loop, typecheck, lint, docs:check, `openspec validate --all --strict`
