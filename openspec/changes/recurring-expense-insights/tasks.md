## 1. API

- [x] 1.1 Pure detection util with tests: each threshold boundary, normalization, separate currencies, time zone day gaps, stopped series
- [x] 1.2 Service (user-scoped query, conversion, partial), shared schema and type, REST and `/v1` routes, MCP `get_report` type; isolation and contract tests

## 2. Web

- [ ] 2.1 Recurring expenses section on the Reports page with client, component tests (empty, partial) and responsive fixture with a long name at 320, 375 and desktop

## 3. Docs and verify

- [x] 3.1 Update `reports.md` with the rule and its limits, `rest-v1.md`, `mcp.md`
- [x] 3.2 Touched tests, integration suite for reports, typecheck, lint, `docs:check`, `openspec validate --all --strict`
