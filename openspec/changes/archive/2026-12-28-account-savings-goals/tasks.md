## 1. Data and contract

- [x] 1.1 Add the two `Account` columns and the `add_account_savings_goal` migration
- [x] 1.2 Add `goalAmount` and `goalDate` to `updateAccountSchema` with validation tests

## 2. API

- [x] 2.1 Validate and clear the goal in `updateAccount` with unit tests
- [x] 2.2 Pure goal-progress util with tests (reference case, overdue, same month, reached, negative balance, partial); attach `goal` in `listAccounts`
- [x] 2.3 Integration tests: cross-user isolation on REST, `/v1` and MCP; net worth and balances unchanged; archive and restore

## 3. Web

- [x] 3.1 Goal fields and progress in the account form General tab; progress on the account list item
- [x] 3.2 Component tests and responsive fixtures at 320, 375 and desktop

## 4. Docs and verify

- [x] 4.1 Update accounts, data-model, `rest-v1.md`, `mcp.md`
- [x] 4.2 Touched tests, integration suite for accounts, typecheck, lint, `docs:check`, `openspec validate --all --strict`
