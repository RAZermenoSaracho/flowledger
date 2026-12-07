## Why

A group's only admin can be removed by themself or leave while other members remain, and there is no way to promote anyone, so the group ends with members and nobody able to manage it (Odoo #156). Only the creator is ever an admin.

## What Changes

- Groups support several admins. An admin sets a member's role (`admin` or `member`) with `PATCH /groups/:id/members/:userId` `{ role }`, mirrored on `/v1` and by the MCP tool `update_group_member_role`.
- Removing, demoting or leaving as the last remaining admin is refused with 409 (`LAST_GROUP_ADMIN_MESSAGE`), including a sole member leaving; the owner archives or deletes the group instead. No automatic promotion, no silent group deletion.
- The admin count and the write run in one Serializable transaction, so two admins leaving or demoting concurrently cannot reach zero.
- Web: the members list gets a Make admin / Make member action for admins of an active group, with the error shown.
- No migration: `GroupRole` already exists.

## Capabilities

### New Capabilities

### Modified Capabilities
- `group-overview`: members can be promoted and demoted from the group detail view.
- `public-rest-api`: member role endpoint and last-admin 409.
- `mcp-group-tools`: `update_group_member_role` tool and last-admin 409 on `remove_group_member`.

## Impact

- `apps/api/src/modules/groups` (update/delete services, controller, routes), `v1.groups.routes.ts`, MCP groups tools, `packages/shared` (schemas, constant), web `GroupMembersSection`, `useGroupManagement`, `groups.client.ts`.
- Docs: `docs/domains/sharing/README.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md`.
