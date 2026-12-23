---
description: Implement a described bug fix or feature following FlowLedger's conventions
argument-hint: <issue description or task>
---

Implement the following on a branch or worktree created from `razs_ai` (never `main`), following the workflow in `docs/development/workflow.md` (the change must have an approved OpenSpec proposal first): $ARGUMENTS

Before writing any code:
1. Read root `AGENTS.md` plus whichever of `apps/api/CLAUDE.md` / `apps/web/CLAUDE.md` / `database/CLAUDE.md` / `packages/shared/CLAUDE.md` applies to the area you're touching.
2. Check `docs/architecture/data-model.md`, `docs/domains/identity/authentication.md`, `docs/integrations/syncfy.md`, or `docs/domains/sharing/README.md` if the task touches that domain.
3. Locate the existing pattern for similar code (e.g. a sibling service/controller/component) and follow it rather than inventing a new shape.

While implementing:
- Follow `.claude/rules/code-style.md` (TSDoc, file-role structure) and, for backend work, `.claude/rules/api-conventions.md`.
- Validate all API input with a shared Zod schema from `packages/shared/src/schemas/` — add one there if it doesn't exist yet, don't inline it.
- Scope every data query by `userId`.
- For a bug fix, first write a regression test that reproduces the reported failure and confirm it fails before the fix (policy: `docs/development/testing.md#regression-tests-for-bug-fixes`); it asserts observable behavior and invariants, not implementation. Frontend changes also get responsive/overflow verification. Skipping it needs owner approval recorded in the tracker.
- Add or update the matching test per `.claude/rules/testing.md` / `docs/development/testing.md` for every changed `controllers/`, `services/`, `utils/`, `hooks/`, or `components/` file.
- Update the documentation in the same change (Definition of Done in `docs/development/workflow.md`): the canonical domain page under `docs/domains/`, `docs/architecture/` or `docs/integrations/`; `docs/api/` when a REST, `/v1` or MCP contract changes; `docs/operations/` when deployment behavior changes; and `openspec/specs/` when requirements change. Then run `npm run docs:check`.

Before considering the task done, run: `npm run typecheck`, `npm run lint`, `npm run test` and `npm run docs:check`. Pull-request CI also runs lint, typecheck, build, unit and integration tests, the migration check, the responsive suite and the docs check ([what CI covers](../../docs/development/testing.md#ci-coverage-matrix)), but run them locally first. Fix anything they surface.

Report back what changed, file by file, and flag anything ambiguous in the task description that you had to make a judgment call on.
