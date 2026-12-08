## ADDED Requirements

### Requirement: Member role tool

For credentials holding `write`, `update_group_member_role` SHALL set a member's role (`admin` or `member`) with the same rules as `PATCH /v1/groups/:id/members/:userId`: group admins only (anyone else gets a not-found result), and demoting the last admin is refused with the last-admin message. Its description SHALL say it changes another user's access and to confirm first. `remove_group_member` SHALL refuse the last admin with the same message.

#### Scenario: Last admin demotion
- **WHEN** the only admin calls `update_group_member_role` with `role: "member"` for themself
- **THEN** the tool returns the last-admin error and the role is unchanged
