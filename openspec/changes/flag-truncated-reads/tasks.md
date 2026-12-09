## 1. API and shared contract

- [ ] 1.1 Cashflow: detect the cap with a limit+1 read and return `partial`; unit tests at the boundary. Verify: `npx vitest run src/modules/reports/services/tests/read.service.test.ts`.
- [ ] 1.2 Transactions: return `meta.truncated` for an unpaginated list; unit tests at the boundary. Verify: `npx vitest run src/modules/transactions`.
- [ ] 1.3 Shared schemas and types for both fields, with schema tests; expose `partial` through the controller and MCP `get_report`.

## 2. Web

- [ ] 2.1 Partial-data notice component with a test; use it in Reports, Dashboard and Transactions.

## 3. Docs and verification

- [ ] 3.1 Update `docs/api/` (REST, `/v1`, MCP) and `docs/domains/`.
- [ ] 3.2 `npm run typecheck`, `npm run lint`, `npm run docs:check`, `openspec validate --all --strict`.
