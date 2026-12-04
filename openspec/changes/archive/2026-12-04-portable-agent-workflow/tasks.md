# Tasks

Prerequisite: `docs-domain-architecture` is merged into the integration branch.

## 1. Canonical workflow pages

- [x] 1.1 Write `docs/development/workflow.md`. It covers the branch model, the OpenSpec-first gate, the Definition of Done (tests plus docs), atomic PRs and task isolation, review and acceptance gates, release promotion, and cleanup and checkout hygiene. Verify that each spec requirement in `development-workflow` maps to a section, and that `docs/README.md` links the page.
- [x] 1.2 Move the full comment standard, file-role structure and naming tables from `CLAUDE.md` into `docs/development/code-style.md`. Verify that the content is identical (diff of the moved lines) and that the page is linked from the index.

## 2. Portable root CLAUDE.md

- [x] 2.1 Rewrite `CLAUDE.md` to the design D2 outline at 110-140 lines. Verify:
  - every line of the old file is mapped to kept, linked page or local file (map included in the PR description);
  - the "Key architectural decisions" and "Constraints for agents" headings still exist.
- [x] 2.2 Run a portability scan of the tracked instruction files for private domains, home or absolute paths, IP addresses, process-manager names, tracker ids, model or orchestration preferences, and `CLAUDE.local.md` dependencies. Expected: no matches. Spec "Fresh clone".

## 3. Deduplicate and fix stale assets (design D4)

- [x] 3.1 Rewrite `.claude/rules/{code-style,testing,api-conventions}.md` as summaries with a leading link to the canonical page. Fix `rules/testing.md:36`. Verify with `docs:check` and a review against the canonical pages.
- [x] 3.2 Replace the restated run, test, env and port sections in `apps/api/CLAUDE.md`, `apps/web/CLAUDE.md`, `database/CLAUDE.md` and `packages/shared/CLAUDE.md` with links. Verify that module-specific guidance is unchanged.
- [x] 3.3 Make `.claude/skills/deploy/SKILL.md` generic, and fix the stale CI claims in it, `CLAUDE.md` and `commands/fix-issue.md`. Verify that `grep -rn "no PR-level CI\|no CI workflow\|no CI gate"` over the tracked instruction files returns nothing.
- [x] 3.4 Add the documentation step to `commands/fix-issue.md`, `commands/review.md` and `agents/code-reviewer.md`. Verify that each names the domain doc, API doc and spec checks from the Definition of Done.

## 4. Local instructions (outside git)

- [x] 4.1 Back up the current `CLAUDE.local.md` to a location outside the repository (the backup must never be inside the working tree, where it would not be ignored), then rewrite it to the design D3 outline from the verified sources. Verify that:
  - the stale port and package statements are corrected;
  - no secrets or credentials appear;
  - `git check-ignore CLAUDE.local.md` succeeds and `git status --porcelain` does not list it.
- [x] 4.2 Verify every command in the local file against its source script or config, and run the non-destructive ones (`npm run lint`, `npm run typecheck`, `npm run docs:check`, `openspec validate --all`) to confirm they work.
- [x] 4.3 Trim the duplicated session memory files to rationale plus pointer, and update the `MEMORY.md` index. Verify that no fact is lost, by comparing against the local file.

## 4b. Refinement: shared rules and regression policy

- [x] 4b.1 Verify agent instruction discovery for Codex and Claude Code from the vendor docs and record the sources in design D2a.
- [x] 4b.2 Create `AGENTS.md` as the canonical rule set (with the new codebase-rule sections), reduce `CLAUDE.md` to a Claude header plus `@AGENTS.md`, and update references in `.claude/agents`, `.claude/commands` and the workspace `CLAUDE.md` files. Verify that `docs:check` passes and no rule text exists in both files.
- [x] 4b.3 Add the regression-test policy to `AGENTS.md`, `docs/development/testing.md` (canonical), `docs/development/workflow.md`, `.claude/rules/testing.md`, `commands/fix-issue.md`, `commands/review.md` and `agents/code-reviewer.md`. Verify with grep that each names it.
- [x] 4b.4 Add token/context optimization and OpenSpec orchestration preferences to `CLAUDE.local.md` (untracked, backed up first) pointing at `AGENTS.md`.
- [x] 4b.5 Re-run the portability scan, `docs:check`, `openspec validate --all --strict`, lint and a fresh-clone check.

## 5. Verification and review

- [x] 5.1 Do a fresh-clone check: clone the PR branch into a temporary directory, confirm that every instruction file's links resolve (`npm run docs:check`) and that there is no reference to an untracked file, then delete the temporary clone.
- [x] 5.2 Get independent reviews (code-reviewer and security-auditor agents) of portability, duplication and secret exposure. Resolve the findings.
- [x] 5.3 PRs into `razs_ai` merged (#143, #144, linked to Odoo #208); owner acceptance recorded in Odoo on 2026-12-04; change archived; finished on `razs_ai`. Promotion to `main` rides the next release with CI.
