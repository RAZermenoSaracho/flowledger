# Tasks

## 1. Reference checker first

- [x] 1.1 Add `scripts/check-docs.mjs` and the root `docs:check` script per design D6. Verify by running it on the current tree, then fix any baseline failures (for example illustrative placeholder paths) so it reports zero before any move. Later failures then come only from the migration.
- [x] 1.2 Seed a temporary broken link and a missing backticked `docs/` path, confirm both are reported with `file:line` and exit 1, then remove the seeds.

## 2. Moves (history-preserving)

- [x] 2.1 `git mv` the whole-file moves (DATA_MODEL → `architecture/data-model.md`; TESTING → `development/testing.md`; qa/DEBTS_UI_QA → `development/manual-qa/debts-ui.md`) in a move-only commit. Verify with `git log --follow` on each target.

## 3. Splits and merges (design D2)

- [x] 3.1 Split DOMAIN_LOGIC into the `domains/{transactions,sharing,accounts,notifications}` pages and `domains/reports.md`. Verify that every source line range in D2 appears in exactly one target and that DOMAIN_LOGIC is removed.
- [x] 3.2 Split AUTH_FLOW into `domains/identity/{authentication,api-keys-and-oauth}.md`. Verify range coverage.
- [x] 3.3 Split PROVIDER_SYNC into `integrations/{README,syncfy,market-data}.md`, dropping the README duplicates. Verify range coverage.
- [x] 3.4 Split NOTIFICATION_MODELS into `domains/notifications/notification-models.md`, `operations/deployment.md` and `api/mcp.md`. Verify range coverage.
- [x] 3.5 Split PUBLIC_API into `api/{README,rest-v1,mcp}.md` and remove `docs/PUBLIC_API.md` (owner decision: no stub; no in-repo or served link depends on it). Verify range coverage.
- [x] 3.6 In `development/testing.md`, replace the machine-specific Vagrant section with the generic Docker requirement and keep the env-var names. Verify that the section has no IPs or home paths. The removed text goes to the local file in `portable-agent-workflow`.
- [x] 3.7 Retire the dated smoke results in the Debts QA guide. Verify that the guide keeps setup, the scenario table and the per-tab checks.

## 4. New documents (design D3)

- [x] 4.1 Write `architecture/{overview,background-jobs,security}.md` from the D2 sources. Verify that each fact cites an existing doc section, spec or module path.
- [x] 4.2 Write `domains/accounts/README.md` and `domains/notifications/push.md` from the named specs and modules. Verify against `openspec/specs/{account-identity,multi-currency-balances,browser-push-notifications}`.
- [x] 4.3 Write `development/README.md` (setup, commands, env). Verify every command exists in a `package.json` script, and that the env table matches `apps/api/src/config/env.ts` and `.env.example` one-to-one.
- [x] 4.4 Write `docs/README.md` (index plus audience legend plus maintenance rules). Verify that it links every file under `docs/` (spec "Every document is indexed").

## 5. README

- [x] 5.1 Rewrite `README.md` to the D7 outline. Verify with the spec scenario "README commands are real" and confirm it has no roadmap, tracker or agent-rule content.

## 6. References

- [x] 6.1 Update the `docs/` references in the root and workspace `CLAUDE.md` files and in `.claude/{rules,commands,agents,skills}`, changing only the link lines. Verify that `docs:check` passes.
- [x] 6.2 Update the 31 test-file comments pointing at `docs/TESTING.md`. Verify that `grep -rn "docs/TESTING.md" apps packages` returns nothing and that `npm run lint` passes.
- [x] 6.3 Add a separate lightweight `docs` job (docs check plus pinned `openspec validate --all`) to `.github/workflows/pr-checks.yml`. Verify that it runs green on the PR.

## 7. Verification and review

- [x] 7.0 Refinement: remove `docs/PUBLIC_API.md` and its index entry after verifying with `git grep` that no live file, served link, MCP text or package metadata references it (archived history is untouched).
- [x] 7.1 Run `npm run docs:check`, `npm run lint` and `npm run typecheck`, and confirm all pass. Confirm `git diff --stat` touches no runtime source apart from comments.
- [x] 7.2 Run a public-safety scan of `docs/` and `README.md` for private domains, home paths, IP addresses, process names and secret patterns. Expected: no matches outside the generic placeholders.
- [x] 7.3 Get an independent review (code-reviewer agent) of content preservation against the D2 map and of duplication against the "one canonical location" requirement.
- [x] 7.4 Docs PRs into `razs_ai` merged (#142, #144, linked to Odoo #208); owner acceptance recorded in Odoo on 2026-12-04; change archived. Promotion to `main` rides the next release with CI (no `[skip ci]`).
