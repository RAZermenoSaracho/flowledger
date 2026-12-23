## Why

`addGroupMember` does not check user blocks. A user you blocked (or who blocked you) can still add you to a group, and the notification is suppressed, so it happens silently (Odoo #177, immediate part).

## What Changes

- Adding a group member is rejected with 400 "This user can't be invited." when the acting admin and the target have a block in either direction. Nothing is created.
- One call to the existing `assertNoBlockedInvitees` helper inside `addGroupMember`, which web, `/v1` and MCP already share. `createGroup` only adds its creator.

## Non-goals

- Invitation and acceptance (Phase 4).
- Removing existing memberships, or checking blocks between the target and other members.

## Capabilities

### Modified Capabilities

- `user-blocking`: blocking now prevents group member addition.

## Impact

`apps/api/src/modules/groups/services/create.service.ts`, its tests, `docs/domains/sharing/README.md`, `docs/api/rest-v1.md`. No schema, migration or contract shape change.
