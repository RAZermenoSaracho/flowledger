## 1. Implementation

- [x] 1.1 Route shared-expense, settlement-request, imported-transaction, account and debt status/type text through `formatEnumLabel()`. Verify: web tests for the touched pages pass.
- [x] 1.2 Update tests asserting the old lowercase text and add multi-underscore cases. Verify: `npx vitest run src/pages src/utils -w web`.
- [ ] 1.3 Responsive suite for /debts, /shared-expenses, /accounts, /transactions passes in CI.
