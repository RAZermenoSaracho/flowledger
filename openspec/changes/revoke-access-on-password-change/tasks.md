## 1. API

- [ ] 1.1 Regression tests first (must fail): `update.service.test.ts` (both paths, wrong password revokes nothing); integration test that after revocation an API key gets 401 and an OAuth refresh fails, another user's credentials survive, and without the flag they keep working
- [ ] 1.2 Add optional `revokeAccess` to `updateUserPasswordSchema`
- [ ] 1.3 In `updatePassword`, add `apiKey.updateMany` and `oAuthGrant.updateMany` (`userId`, `revokedAt: null`) to the existing transaction when set

## 2. Web

- [ ] 2.1 Test first in `ChangePasswordDialog.test.tsx` (unchecked by default, counts shown, flag sent)
- [ ] 2.2 Checkbox with counts from the existing `["api-keys"]` and `["oauth-grants"]` queries (count only unrevoked, unexpired keys); send the flag; invalidate both queries on success

## 3. Docs and verification

- [ ] 3.1 Update `authentication.md` (`PATCH /auth/password`) and `api-keys-and-oauth.md`
- [ ] 3.2 Tests, typecheck, lint, `docs:check`, `openspec validate --all --strict`, 320/375 px check, code and security review
