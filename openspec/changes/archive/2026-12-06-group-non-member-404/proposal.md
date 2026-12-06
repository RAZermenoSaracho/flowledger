## Why

`getGroupMembership` answers a non-member with `400 "Group does not exist for this user"`, while group reads already answer `404`. A transaction naming a foreign `groupId` therefore reveals a status different from a missing group (Odoo #157).

## What Changes

- `apps/api/src/modules/groups/services/read.service.ts`: `getGroupMembership` throws `notFound("Group")` (404) for a non-member. All callers inherit it: group category checks, group self-leave, category scope reads and the transaction `groupId` validation (its separate archived-group `400` is unchanged).
- Unit tests asserting the old `400` are updated; REST `/v1` and MCP regression tests assert a foreign and a random `groupId` give the same response.
- `docs/api/rest-v1.md` notes the `404`.

## Capabilities

### Modified Capabilities
- `financial-data-isolation`: group membership failures are indistinguishable from a missing group.

## Impact

API behavior only (`400` becomes `404` for non-members); no schema, data or dependency changes.
