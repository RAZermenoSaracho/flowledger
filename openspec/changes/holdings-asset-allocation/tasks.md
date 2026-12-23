## 1. API

- [ ] 1.1 Add `onExact` to `valueAccountHoldings`; existing holdings and net worth tests stay green
- [ ] 1.2 Allocation service with tests: kind sums, conversion, partial, archived, empty, isolation
- [ ] 1.3 Shared schema and type, REST and `/v1` routes, MCP `get_report` type, contract tests

## 2. Web

- [ ] 2.1 Allocation section on the Reports page with client, component tests (partial, empty) and responsive fixture at 320, 375 and desktop

## 3. Docs and verify

- [ ] 3.1 Update `reports.md`, `rest-v1.md`, `mcp.md`
- [ ] 3.2 Touched tests, integration suite for reports, typecheck, lint, `docs:check`, `openspec validate --all --strict`
