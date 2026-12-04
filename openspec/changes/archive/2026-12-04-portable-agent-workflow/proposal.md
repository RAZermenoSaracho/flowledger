# Proposal

## Why

The root `CLAUDE.md` (272 lines) is loaded by every agent session on every clone of this public repository, but it mixes three kinds of content:

- **Portable engineering rules.**
- **The owner's private workflow:** a 57-line block of Odoo project, stage, tag and state ids, the Opus/Sonnet/Codex orchestration, and the backup policy.
- **Stale claims.** For example, line 105 says "no CI workflow runs on pull requests", although `.github/workflows/pr-checks.yml` exists. The same claim appears in `.claude/skills/deploy/SKILL.md:18` and `.claude/commands/fix-issue.md:19`.

`.claude/rules/testing.md:36` sends every clone to the gitignored `CLAUDE.local.md`. The tracked deploy skill publishes private hostnames, paths and process names.

There are two further gaps:
- Nothing makes documentation part of the Definition of Done the way tests are, so docs drift with every feature.
- The owner's established workflow is not written down where agents reliably read it: OpenSpec explore→propose→approval, strict one-task isolation, the release and backup protocol, and checkout hygiene. Today it lives in session memory files and ad-hoc prompts.

## What Changes

- **Portable root `CLAUDE.md`** (target 110-140 lines) for any clone. It covers:
  - the repository map, with pointers to `docs/README.md`;
  - non-negotiable security and financial-correctness constraints;
  - the data policy;
  - the mandatory OpenSpec workflow (explore → propose → explicit approval → apply → verify → archive);
  - the **Definition of Done**: tests *and* affected docs, API/MCP docs, ops docs and OpenSpec specs updated in the same PR;
  - atomic PRs and one-task-at-a-time isolation;
  - review and acceptance gates;
  - safe cleanup principles;
  - "the backlog lives in an external tracker, never in Markdown";
  - how to discover project tools (`CLAUDE.local.md` if present, MCP servers, `.claude/commands` and skills).
- **New `docs/development/workflow.md`**, the canonical page for the human workflow: branch model (`razs_ai` integration, `main` release), PR flow, Definition of Done, review gates and cleanup. **New `docs/development/code-style.md`**, the canonical page for the full comment standard, file roles and naming. `.claude/rules/*` stay as condensed, always-loaded checklists that link to these pages.
- **Deduplicate** the workspace `CLAUDE.md` files and `.claude/rules`: replace their restated run, test, env and naming sections with links, and keep module-specific guidance. Fix the stale CI claims.
- **Make the tracked `.claude` assets portable:**
  - the deploy skill becomes generic and points at `docs/operations/deployment.md`; owner specifics move to the local file;
  - `fix-issue` and `review` gain the documentation step;
  - the `code-reviewer` agent checks that docs were updated.
- **Rewrite the untracked local `CLAUDE.local.md`** (never staged), reconciling the existing contents and memory facts. It covers:
  - this machine's process map, where 4000/5173 are **production**;
  - orchestration;
  - the Odoo control plane, with its ids, tags, colors, stages, states, automations and evidence rules;
  - OpenSpec gate specifics;
  - strict task isolation;
  - verified local, CI and staging commands;
  - the release protocol with the production backup bundle;
  - the QA data and credential policy;
  - the cleanup and checkout-hygiene checklist;
  - host safety limits.
- Trim the session memory files that become duplicates into pointers.

## Refinement (owner request)

- **Shared agent rules:** the portable rules move to a root `AGENTS.md` (canonical, read natively by Codex and other agents). `CLAUDE.md` becomes a short Claude Code header that imports it with `@AGENTS.md`, so Claude Code reads the identical rules and no copy diverges. Claude Code does not read `AGENTS.md` when a `CLAUDE.md` exists, hence the import.
- **Codebase rules emphasized:** new sections on financial correctness and data integrity, security and authorization, API/`/v1`/MCP parity, UI quality and responsive behavior, and testing and regression prevention.
- **Mandatory regression-test policy:** every bug fix includes a regression test that fails before the fix whenever feasible. Canonical page `docs/development/testing.md`, summarized in the workflow page, `.claude/rules/testing.md`, `fix-issue`, `review` and the `code-reviewer` agent.
- **Personal workflow stays local:** token and context optimization and OpenSpec orchestration preferences go in `CLAUDE.local.md`, which points at `AGENTS.md` instead of duplicating rules.

## Capabilities

### New Capabilities
- `development-workflow`: the contributor and agent workflow contract. It covers:
  - the OpenSpec-first gate;
  - the Definition of Done including documentation;
  - atomic PRs and task isolation;
  - portable versus local agent instructions;
  - repository hygiene at task completion.

### Modified Capabilities
<!-- none -->

## Impact

- **Files:**
  - `CLAUDE.md`, `apps/api/CLAUDE.md`, `apps/web/CLAUDE.md`, `database/CLAUDE.md`, `packages/shared/CLAUDE.md`;
  - `.claude/rules/*.md`, `.claude/skills/deploy/SKILL.md`, `.claude/commands/{fix-issue,review}.md`, `.claude/agents/code-reviewer.md`;
  - new `docs/development/{workflow,code-style}.md`.
- **Local only, not in the PR:** `CLAUDE.local.md` and the memory directory.
- **Depends on `docs-domain-architecture`**, which must be merged first because this change links to the new doc paths.
- No product code, CI behavior or deployment changes.
