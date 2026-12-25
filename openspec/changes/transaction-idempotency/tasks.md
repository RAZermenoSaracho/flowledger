## 1. Implementation

- [x] 1.1 Migration and schema (see proposal)
- [x] 1.2 `createTransaction` takes an optional key: lookup, hash, atomic insert, unique-violation recovery
- [x] 1.3 Header on both REST routes, `idempotencyKey` on the MCP tool, tool description

## 2. Verify

- [x] 2.1 Integration tests (real Postgres) for every spec scenario, on all three surfaces; concurrent case with parallel requests
- [ ] 2.2 `docs/api/` including retention; typecheck, lint, tests, docs:check, openspec, review
