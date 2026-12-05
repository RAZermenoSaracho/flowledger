## 1. Shared contract

- [ ] 1.1 Add `LAST_GROUP_ADMIN_MESSAGE`, `updateGroupMemberRoleSchema` and `updateGroupMemberRoleToolSchema`; schema tests.

## 2. API

- [ ] 2.1 `removeGroupMember` counts admins in a Serializable transaction and refuses the last admin with 409; unit tests (last admin, two admins, sole member, non-admin).
- [ ] 2.2 `updateGroupMemberRole` service (admin only, idempotent, last-admin demotion 409); unit tests.
- [ ] 2.3 REST `PATCH /groups/:id/members/:userId`, `/v1` route with audit `group.update_member_role`, MCP `update_group_member_role`; controller tests.
- [ ] 2.4 Integration tests: concurrent two-admin leave/demote race, `/v1` and MCP parity.

## 3. Web

- [ ] 3.1 Client, mutation and Make admin / Make member control with surfaced errors; component and hook tests.

## 4. Docs and verification

- [ ] 4.1 Update `docs/domains/sharing/README.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md`.
- [ ] 4.2 typecheck, lint, tests, `npm run docs:check`, `openspec validate --all --strict`.
