# development-workflow Specification

## Purpose
Defines how changes to FlowLedger are planned, implemented, documented, reviewed and closed. It also defines how agent instructions are split between portable tracked files and an untracked local file.

## Requirements

### Requirement: OpenSpec-first planning gate
Every feature, bug fix or behavior-changing refactor SHALL start with an exploration and an OpenSpec proposal under `openspec/changes/<name>/`, containing a proposal, specs, a design when needed, and tasks. Implementation code SHALL NOT be written until the owner explicitly approves that proposal. One tracked task MAY map to several OpenSpec changes when each is independently reviewable.

#### Scenario: Implementation without approval
- **WHEN** a proposal exists but the owner has not approved it
- **THEN** no implementation commit for that change is pushed

#### Scenario: Several proposals for one task
- **WHEN** a task's scope splits into independently reviewable parts
- **THEN** each part has its own change directory, and the task references all of them

### Requirement: Definition of Done includes documentation
A behavior-changing PR SHALL include, in the same PR:
- the matching automated tests;
- the updated canonical domain documentation under `docs/`;
- the updated `docs/api/` page when a REST, `/v1` or MCP contract changes;
- the updated `docs/operations/` page when deployment or infrastructure changes;
- the updated OpenSpec specs when requirements change.

`README.md` SHALL change only when high-level features or setup change. Deferring documentation to a later task SHALL require explicit owner approval, recorded on the task.

#### Scenario: Feature PR without docs
- **WHEN** a PR changes the observable behavior of a documented domain and does not touch that domain's page
- **THEN** review marks it incomplete

#### Scenario: Contract change
- **WHEN** a PR adds or changes a `/v1` endpoint or an MCP tool
- **THEN** the same PR updates the corresponding `docs/api/` page

### Requirement: Regression test for every bug fix
Every bug fix SHALL include a regression test that reproduces the original failure and fails before the fix whenever technically feasible, and that remains in the suite. The test SHALL assert externally observable behavior and invariants, not implementation details. Frontend changes SHALL include responsive and overflow verification at appropriate viewports. An exception SHALL require explicit owner approval recorded in the task tracker.

#### Scenario: Bug fix PR
- **WHEN** a PR fixes a defect
- **THEN** it contains a test that fails against the pre-fix code and passes with the fix

#### Scenario: Fix cannot be reproduced in automation
- **WHEN** no automated reproduction is technically feasible
- **THEN** the PR cites an owner-approved exception recorded in the tracker and states how the fix was verified

#### Scenario: Layout defect
- **WHEN** a fix addresses horizontal overflow or another responsive defect
- **THEN** the regression is covered by the responsive suite at a mobile viewport

### Requirement: Shared agent rules
The portable engineering rules SHALL live in one root `AGENTS.md`, read natively by agents that support it. Root `CLAUDE.md` SHALL import it with `@AGENTS.md` and SHALL contain only Claude Code specifics. No rule text SHALL be duplicated between the two files, and `AGENTS.md` SHALL cover repository orientation, financial correctness and data integrity, security and authorization, API/`/v1`/MCP parity, UI quality and responsive behavior, testing and regression prevention, documentation maintenance, the OpenSpec workflow, task isolation, review gates and safe cleanup.

#### Scenario: Two agents, one rule set
- **WHEN** Claude Code and Codex start in the same clone
- **THEN** both load the same rules from `AGENTS.md`

#### Scenario: No divergent copy
- **WHEN** a rule changes
- **THEN** it is edited once in `AGENTS.md`, and `CLAUDE.md` needs no matching edit

### Requirement: Definition of Done UI responsiveness
Changes to web UI SHALL keep every page free of horizontal overflow at mobile and desktop widths, and a new web route SHALL be added to the responsive route inventory in the same PR.

#### Scenario: New route
- **WHEN** a PR adds a router path
- **THEN** the route inventory includes it, and the responsive route-inventory test passes

### Requirement: Atomic PRs and task isolation
Only one tracked task SHALL be in active implementation or staging acceptance at a time. PRs SHALL contain one coherent change and SHALL NOT bundle unrelated features or opportunistic refactors. Parallel agents SHALL work only on independent subtasks of the active task, and SHALL NOT edit the same files concurrently.

#### Scenario: Second task while one awaits acceptance
- **WHEN** a task is deployed to staging and awaiting owner acceptance
- **THEN** no other task's changes are merged to the integration branch or deployed to staging

### Requirement: Portable tracked agent instructions
Tracked agent instruction files (`AGENTS.md`, `CLAUDE.md` files and `.claude/**`, excluding vendored skills) SHALL work on a fresh clone. They SHALL NOT contain secrets, private hostnames, absolute machine paths, process-manager names, private tracker identifiers or personal orchestration preferences. They SHALL NOT require reading an untracked file. Each tracked instruction SHALL state a rule once and link to its canonical documentation page instead of restating it.

#### Scenario: Fresh clone
- **WHEN** an agent starts in a fresh clone without `CLAUDE.local.md`
- **THEN** every instruction it loads resolves to tracked files, and none references missing local files or machine paths

#### Scenario: Stale claim
- **WHEN** a tracked instruction describes CI, commands or files
- **THEN** the description matches the current workflows, scripts and paths

### Requirement: Local instructions stay untracked
Owner- and machine-specific instructions SHALL live in root `CLAUDE.local.md`. That file SHALL be listed in `.gitignore` and SHALL never be staged, committed or pushed.

#### Scenario: Ignore rule holds
- **WHEN** `git check-ignore CLAUDE.local.md` runs
- **THEN** it reports the ignore rule, and `git ls-files CLAUDE.local.md` prints nothing

### Requirement: Repository hygiene at task completion
When a task completes, the working checkout SHALL be:
- attached to the integration branch, not in detached HEAD;
- synchronized with its remote;
- free of uncommitted changes and untracked artifacts from the task.

Merged temporary branches and worktrees for the task SHALL be removed. Unmerged or unrelated branches and user changes SHALL be preserved.

#### Scenario: Completion check
- **WHEN** a task is closed
- **THEN** `git symbolic-ref HEAD` names the integration branch, `git status --porcelain` is empty, and no merged branch or worktree created for the task remains

#### Scenario: Unrelated work present
- **WHEN** cleanup finds a branch or worktree with commits not contained in the integration branch
- **THEN** it is left in place and reported, not deleted
