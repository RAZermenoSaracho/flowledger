## 1. Fix

- [x] 1.1 `getGroupMembership` throws `notFound("Group")`; update the unit tests that asserted `400`. Verify: groups `read.service` and `transactionValidation.service` tests.
- [x] 1.2 Integration regression: foreign vs random `groupId` on `POST /v1/transactions` and MCP `create_transaction` give identical errors. Verify: `v1.groups` and `mcp.groups` integration tests.
- [x] 1.3 Update `docs/api/rest-v1.md`. Verify: `npm run docs:check`.
