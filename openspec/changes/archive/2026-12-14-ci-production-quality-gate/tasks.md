## Single PR (after owner approval of this proposal)

- [ ] 1.1 Measure baseline: record job runtimes of the last 10 `PR checks` runs and a first full local-equivalent timing of lint, typecheck, unit and integration (the Docker VM owner slot). Verify: numbers in `design.md` replaced with measurements.
- [ ] 1.2 Workflow `ci.yml` (jobs `static`, `build`, `unit`, `integration`, `migrations`, `security`, `gate`); keep `pr-checks.yml` `docs` and `responsive` unchanged; `cancel-in-progress` only for `pull_request`. Verify: `npm run workflows:check`, `npm run test:scripts`.
- [ ] 1.3 Migration job: empty `migrate deploy`, `migrate diff --exit-code`, upgrade path from the base ref's migrations. Verify on a throwaway branch.
- [ ] 1.4 Security job: advisory `npm audit --omit=dev --audit-level=high` (baseline currently has 2 critical and 16 high advisories). Verify: job concludes success.
- [ ] 1.5 Throwaway branch (never merged, deleted after): injected failing integration test, failing migration, schema drift, lint error, cancelled run. Verify each blocks `gate`; record run links in the Odoo chatter.
- [ ] 1.6 Docs: coverage matrix and exclusions in `docs/development/testing.md`, required checks in `docs/development/workflow.md`, `docs/operations/ci-security.md`, `docs/operations/pull-deploy.md`; fix the `AGENTS.md` CI sentence. Verify: `npm run docs:check`.
- [ ] 1.7 Owner actions (not agent): add `gate` to the rulesets and host `REQUIRED_CHECKS` only after the first green `main` run. Verify: `gh api` ruleset read, poller dry-run `WAIT`/`REJECT` on a red fixture.
- [ ] 1.8 `openspec validate --all --strict`.
