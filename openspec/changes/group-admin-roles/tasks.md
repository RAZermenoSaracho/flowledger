## 1. Shared contract

- [x] 1.1 Add `LAST_GROUP_ADMIN_MESSAGE`, `updateGroupMemberRoleSchema` and `updateGroupMemberRoleToolSchema`; schema tests.

## 2. API

- [x] 2.1 `removeGroupMember` counts admins in a Serializable transaction and refuses the last admin with 409; unit tests (last admin, two admins, sole member, non-admin).
- [x] 2.2 `updateGroupMemberRole` service (admin only, idempotent, last-admin demotion 409); unit tests.
- [x] 2.3 REST `PATCH /groups/:id/members/:userId`, `/v1` route with audit `group.update_member_role`, MCP `update_group_member_role`; controller tests.
- [x] 2.4 Integration tests: concurrent two-admin leave/demote race, `/v1` and MCP parity.

## 3. Web

- [x] 3.1 Client, mutation and Make admin / Make member control with surfaced errors; component and hook tests.

- [x] 3.2 Replace the inline role buttons with a per-row actions menu (Make admin, Make member, Remove member with confirmation) and add Leave group to the group actions menu for every member; component, page and responsive scenarios.

- [x] 3.3 Present members as `ListView` of `RecordCard` rows (role subtitle, three-dot menu via new `RecordCard` `actionsDisplay="menu"`) instead of a table; component and `RecordCard` tests.
- [x] 3.4 Align the Members tab with the categories layout: header count, search bar (client-side by name, username, role), green "+" Add member modal replacing the inline user search; component, mapper and responsive scenario.

## 4. Docs and verification

- [x] 4.1 Update `docs/domains/sharing/README.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md`.
- [x] 4.2 typecheck, lint, tests, `npm run docs:check`, `openspec validate --all --strict`.
