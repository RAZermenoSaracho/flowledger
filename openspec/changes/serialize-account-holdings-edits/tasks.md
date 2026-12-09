## 1. Implementation
- [x] 1.1 Run the type-change holdings checks and write inside `runSerializable` in `update.service.ts`
- [x] 1.2 Run `applyHoldingChanges` inside `runSerializable` with retry

## 2. Tests and docs
- [x] 2.1 Unit tests for Serializable isolation, 409 and retry
- [x] 2.2 Docker-backed concurrent type-change vs holdings-edit regression test
- [x] 2.3 Update `docs/domains/accounts/holdings.md`
- [x] 2.4 typecheck, lint, accounts tests, integration test, docs:check, `openspec validate --all --strict`
