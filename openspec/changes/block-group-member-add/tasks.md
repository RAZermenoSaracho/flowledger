## 1. Implementation

- [ ] 1.1 Regression tests first (must fail): unit test in `groups/services/tests/create.service.test.ts` (blocked target rejected, nothing created); `tests/integration/v1.groups.integration.test.ts` for both block directions (400, no `GroupMember`, `CategoryUser` or notification rows); one blocked-add case in `mcp.groups.integration.test.ts`
- [ ] 1.2 In `addGroupMember`, call `assertNoBlockedInvitees(userId, [memberUserId], tx)` first inside the transaction (after the already-member 409)

## 2. Docs and verification

- [ ] 2.1 Update "Blocking" in `docs/domains/sharing/README.md` and the blocking paragraph in `docs/api/rest-v1.md`
- [ ] 2.2 Touched tests, typecheck, lint, `docs:check`, `openspec validate --all --strict`, code and security review
