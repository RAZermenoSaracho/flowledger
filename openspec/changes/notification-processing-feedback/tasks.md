## 1. Data and contract

- [ ] 1.1 Migration and schema (see proposal), shared notification types and model schemas
- [ ] 1.2 Model create/update/read carry the flags; publish and install ignore them; MCP tool descriptions

## 2. Delivery

- [ ] 2.1 `notifyRunOutcome` with tests for each outcome, flag off, hourly dedupe, duplicate run, insert failure
- [ ] 2.2 Call it from the worker and `failLostRuns`
- [ ] 2.3 Push body and target path for the three types

## 3. Web

- [ ] 3.1 Three checkboxes in the General block above Description (#135)
- [ ] 3.2 Target and label for the types; Logs tab `run` filter (verify the logs query accepts an `id` condition)

## 4. Verify

- [ ] 4.1 Integration test: ingest a failing run twice, one run and one notification; ownership of the run link
- [ ] 4.2 Docs: `docs/domains/notifications/`, `docs/api/`, then tests, typecheck, lint, docs:check, openspec, security review (user data)
