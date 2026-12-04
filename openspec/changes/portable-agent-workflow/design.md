# Design

## Context

A read-only audit on 2026-12-04 at razs_ai `5afde6f7` found the following. Motivation is in proposal.md.

**Root `CLAUDE.md`, by line range:**
- **Portable:** 1-100 (layout, run, env, architecture), 109-126 apart from the branch and backup lines, 184-272 (OpenSpec role, constraints, comment standard, file roles, naming, docs table).
- **Owner-specific:** 112 (branch line, kept as a portable fact in the workflow page), 119-123 (backup policy), 127-183 (Odoo block), 185 (orchestration).
- **Stale:** 105, the CI claim. PR CI exists, but runs only the web typecheck, one web unit test and the responsive suite.

**Duplication:**
- `.claude/rules/code-style.md` restates `CLAUDE.md` 195-258.
- The "every changed file gets a test" rule appears in five places: `CLAUDE.md`, `rules/testing.md`, `commands/fix-issue.md`, `commands/review.md` and `agents/code-reviewer.md`.
- Ports and run commands are repeated in every workspace `CLAUDE.md`.

**Stale or non-portable `.claude` assets:**
- `deploy/SKILL.md`: 18 (stale CI claim), and 14-16, 24-41 (private paths, domains, process names).
- `commands/fix-issue.md:19` (stale CI claim).
- `rules/testing.md:36` (points to a gitignored file).

**Local `CLAUDE.local.md` (49 lines):**
- Accurate: the Docker VM, the throwaway API instance and the sibling query-engine package.
- Stale:
  - It labels ports 4000/5173 as the dev servers, but on this host they serve **production**.
  - It names the wrong package for the query-engine dependency.
- Missing: orchestration, the Odoo control plane, the OpenSpec gate, task isolation, release, backup and cleanup, and checkout hygiene.

**Session memory:** four files hold rules that belong in the local file: the tracker-only backlog, the Odoo lifecycle, the backup policy, and production on dev ports.

**Verified facts carried into the docs:**
- There is no `razs_dev` branch or reference anywhere. `razs_ai` is the integration branch (`CLAUDE.md:112`, README branch section, `pr-checks.yml` triggers).
- `CLAUDE.local.md` is ignored (`.gitignore:82`) and untracked.
- The concrete command reference (scripts, Docker variables, responsive suite, CI jobs, OpenSpec 1.13.1) was verified against the files and recorded on the private task. It is not repeated here because this repository is public.

## Goals / Non-Goals

**Goals:**
- A fresh clone gets correct, portable guidance.
- The owner's machine gets the complete private workflow.
- Every rule is stated once.

**Non-Goals:**
- No change to tool permissions (`.claude/settings.json`), hooks or CI behavior.
- No removal of the vendored skill copies (`.agents/skills` versus `.claude/skills`); this is listed as an owner decision.
- No change to tracker automations.

## Decisions

### D1. Three layers, one canonical home per rule

```text
always loaded by agents          canonical human docs                 local only
+---------------------------+    +-----------------------------+      +------------------------+
| CLAUDE.md (short, rules)  |--->| docs/development/workflow.md|      | CLAUDE.local.md        |
| .claude/rules/* (summary) |--->| docs/development/code-style |      |  (owner workflow,      |
| apps/*/CLAUDE.md (module) |--->| docs/development/testing.md |      |   machine, tracker ids,|
+---------------------------+    | docs/architecture/security  |      |   verified commands)   |
                                 +-----------------------------+      +------------------------+
```

- `CLAUDE.md` keeps only rules agents must always obey, each with a link.
- `.claude/rules/*` stay, because they are auto-loaded condensed checklists, and each starts with a link to its canonical page.
- Alternative considered: delete `.claude/rules`. Rejected, because they are the reliably loaded context; a summary plus link is cheaper than a full page.

### D2a. Shared rules file (refinement)

Verified sources: Codex builds its instruction chain from `AGENTS.md` files from the repository root down to the working directory, concatenated so closer files win (https://developers.openai.com/codex/guides/agents-md). Claude Code reads `CLAUDE.md`, supports `@path/to/file` imports (relative to the importing file, recursive up to four hops), and reads `AGENTS.md` only when no `CLAUDE.md` exists; the documented way to share one file is an `@AGENTS.md` import inside `CLAUDE.md` (https://code.claude.com/docs/en/memory). Decision: `AGENTS.md` holds all portable rules (canonical); root `CLAUDE.md` is an import plus Claude-only notes. The D2 outline below describes the content, now located in `AGENTS.md`, extended with the codebase-rule sections and the regression-test policy. Workspace `CLAUDE.md` files stay Claude-loaded and link to `AGENTS.md`.

### D2. Portable root CLAUDE.md outline (target 110-140 lines)

1. **What FlowLedger is.** Two lines, plus a map pointing to `docs/README.md`.
2. **Repository layout.** Kept, with the docs folder added.
3. **How to run and test.** Five commands, linking to `docs/development/README.md`.
4. **Non-negotiable constraints.** Security, financial correctness, partial-figure honesty, ownership scoping, migrations only, destructive-op approval, pre-production data policy, English only, Group terminology, the provider adapter, Zod validation, smallest maintainable change. Rationale lives in `docs/architecture/security.md` and `overview.md`.
5. **Workflow (mandatory).**
   - explore → propose → owner approval → apply → verify (tests, lint, typecheck, `docs:check`, independent review) → atomic PR to the integration branch → staging acceptance when applicable → approved promotion → archive and cleanup;
   - details are in `docs/development/workflow.md`.
6. **Definition of Done.** The checklist from the spec, with tests *and* docs in the same PR.
7. **Atomic PRs and task isolation.** One active task, small PRs, parallel agents only on independent subtasks, no overlapping edits.
8. **Review and acceptance gates.** Never merge to the release branch or deploy without explicit owner approval for that promotion.
9. **Safe cleanup principles.**
   - look before deleting;
   - never delete unmerged or unrelated work;
   - end on the integration branch with a clean tree;
   - never print secrets.
10. **Backlog.** Tracked in the project's external tracker, never in Markdown files. The local instructions name the tracker.
11. **Discovering tools.** Read `CLAUDE.local.md` if present, list the configured MCP servers, and see `.claude/commands` and `.claude/skills`.
12. **Code style.** A three-line summary, linking to `docs/development/code-style.md` and `.claude/rules/code-style.md`.

Agent files rely on the heading names "Key architectural decisions" and "Constraints for agents", so those headings are kept.

### D3. Local CLAUDE.local.md outline (untracked)

Sections, filled from verified sources: the existing file, the memory files, the `CLAUDE.md` Odoo block, and the commands audit recorded on the task.

1. **Machine map.** Which ports, processes and checkouts are production, staging or dev; how to verify a listener's working directory before touching it; host safety limits (no reboot or restart of production, no VM or runtime changes without approval).
2. **Orchestration.** Opus decides and orchestrates. Sonnet subagents do bounded work, each with a clear file ownership. `/codex:rescue` handles narrow mechanical work. Independent review agents check each change. Context and token discipline.
3. **Tracker control plane (Odoo).**
   - project, stage, state and tag ids;
   - the `[ISSUE]`/`[INTENT]` prefixes and colors;
   - the deduplication search;
   - description and acceptance-criteria format;
   - chatter at milestones;
   - stage automations, never bypassed;
   - the plan-approval gate;
   - In Review only for staging acceptance;
   - Cleanup → Done only after production verification.
4. **OpenSpec gate specifics.** `/opsx:explore` then `/opsx:propose`; the task links to its change(s); `/opsx:apply` only after approval; archive after release.
5. **Strict task isolation.** One task from Plan to Done before the next. One staging candidate at a time. Never deploy over a candidate awaiting acceptance.
6. **Verified commands.**
   - full and per-workspace tests;
   - Docker-backed integration tests: the VM start/stop and the exported variables;
   - a dummy `DATABASE_URL` for `prisma generate` in a fresh worktree;
   - single-worker runs under host load limits;
   - the responsive suite runs in CI because local Chromium is unavailable on this host;
   - typecheck, lint, `docs:check`, `openspec validate --all`;
   - the CI jobs and what they do *not* cover;
   - staging deploy and verification;
   - production-safe smoke checks.
7. **Release protocol.**
   - feature branch → PR into the integration branch → staging deploy and verification → owner acceptance;
   - release PR to `main`, after the production backup bundle (database dump verified by a test restore, previous commit, process-manager dump, rollback notes);
   - merge, then watch the deploy run, then verify (health, assets, service worker, migrations, data fingerprint);
   - tracker closure, then OpenSpec archive, then cleanup;
   - docs-only promotions use `[skip ci]`;
   - staging is disposable: no staging backups.
8. **QA data and credentials.** Seed only on staging. Never print credentials. Rotate after acceptance. Delete only clearly disposable QA records, with owner approval when real accounts are linked.
9. **Cleanup and checkout hygiene checklist.**
   - remove the task's merged worktrees and branches, local and remote;
   - keep unmerged and unrelated ones;
   - stop temporary processes;
   - remove temporary files;
   - `git switch <integration branch>` rather than a detached checkout, even when the staging checkout must sit at the integration head;
   - fast-forward;
   - `git status` clean;
   - verify `CLAUDE.local.md` is still ignored.
10. **Sibling packages.** Correct the query-engine package name and its build and publish commands.

Facts move out of the memory files into this file. Each memory file then keeps only its incident rationale and a pointer.

### D4. Fix the stale and non-portable assets

| File | Change |
|---|---|
| `CLAUDE.md:105`, `deploy/SKILL.md:18`, `commands/fix-issue.md:19` | Describe PR CI accurately (web typecheck plus responsive suite plus `docs:check`) and keep "run typecheck, lint and test yourself". |
| `rules/testing.md:36` | Use a generic "integration tests need a reachable Docker daemon" note. |
| `deploy/SKILL.md` | Keep the generic trigger flow and the "never push to main without approval" rule, and link to `docs/operations/deployment.md`. Owner paths, domains and process names move to the local file. |
| `commands/fix-issue.md`, `commands/review.md`, `agents/code-reviewer.md` | Add a step that checks the affected domain or API docs and specs were updated. |
| workspace `CLAUDE.md` files | Replace the restated run, test, env and port sections with links. Keep module-specific content. |

## Risks / Trade-offs

- **[A shorter CLAUDE.md drops a rule agents relied on]** Mitigations:
  - a reviewer maps every removed line to its new home: kept, linked page or local file;
  - the line-by-line map is part of the PR description.
- **[The local file is not backed up or versioned]** This is an accepted trade-off, because it must stay untracked. Mitigation: its non-secret structure is recorded in this design and on the task.
- **[Private identifiers already published in git history]** This change only stops further exposure. Rewriting public history is out of scope and listed as an owner decision.
- **[Workflow rules conflict with skills and commands]** Mitigation: the commands and skills reference `workflow.md` instead of restating it.

## Migration Plan

- **PR scope:** one docs and agent-instruction PR into `razs_ai`, merged after `docs-domain-architecture`. Verify with `docs:check`, lint, and a fresh-clone check (`git clone` into a temporary directory, then grep the tracked instruction files for private patterns).
- **Local file and memory:** updated in the same window, outside git. Verify that `git status` shows nothing for them.
- **Promotion:** docs-only with `[skip ci]` after owner acceptance.
- **Rollback:** revert the merge. The previous local file is kept as a backup outside the repository until acceptance.
