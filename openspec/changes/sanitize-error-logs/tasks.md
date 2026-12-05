## 1. Helper
- [ ] 1.1 Add `utils/describeError.ts` with tests (message, meta and email absent; frames kept)

## 2. Log sites
- [ ] 2.1 Use it in errorHandler, MCP toolResult, Google link, refresh-token cleanup, Frankfurter, Binance and Syncfy webhook failure, with tests asserting no message in console args

## 3. Docs and verification
- [ ] 3.1 Update `docs/architecture/security.md`
- [ ] 3.2 typecheck, lint, tests, docs:check, `openspec validate --all --strict`
