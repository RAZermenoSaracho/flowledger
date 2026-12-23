## 1. Data and contract

- [ ] 1.1 Add the two `Account` columns and the `add_account_savings_goal` migration
- [ ] 1.2 Add `goalAmount` and `goalDate` to `updateAccountSchema` with validation tests

## 2. API

- [ ] 2.1 Validate and clear the goal in `updateAccount` with unit tests
- [ ] 2.2 Pure goal-progress util with tests (reference case, overdue, same month, reached, negative balance, partial); attach `goal` in `listAccounts`
- [ ] 2.3 Integration tests: cross-user isolation on REST, `/v1` and MCP; net worth and balances unchanged; archive and restore

## 3. Web

- [ ] 3.1 Goal fields and progress in the account form General tab; progress on the account list item
- [ ] 3.2 Component tests and responsive fixtures at 320, 375 and desktop

## 4. Docs and verify

- [ ] 4.1 Update accounts, data-model, `rest-v1.md`, `mcp.md`
- [ ] 4.2 Touched tests, integration suite for accounts, typecheck, lint, `docs:check`, `openspec validate --all --strict`
