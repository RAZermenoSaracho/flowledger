# agent-skill-layout Specification

## Purpose
Give Claude Code and Codex the same intended repository skills from one canonical source.

## ADDED Requirements

### Requirement: Both agents expose the same intended skills
The seven design skills (`banner-design`, `brand`, `design`, `design-system`, `slides`, `ui-styling`, `ui-ux-pro-max`) SHALL be authored in `.claude/skills/` and mirrored into `.agents/skills/`. The `openspec-*` skills SHALL exist in both trees. `.claude/skills/deploy` is Claude-only.

#### Scenario: Both trees list the same skills
- **WHEN** the folders under `.claude/skills/` and `.agents/skills/` are listed
- **THEN** both contain all seven design skills and the same `openspec-*` folders

#### Scenario: Fresh clone
- **WHEN** the repository is cloned without running any install or sync step
- **THEN** both trees are complete and no symlink is involved

### Requirement: The mirror is generated, not hand-edited
`npm run skills:sync` SHALL rebuild the mirrored skills in `.agents/skills/` from `.claude/skills/`, rewriting `.claude/skills/` to `.agents/skills/` in each `SKILL.md`, and SHALL leave `openspec-*` untouched.

#### Scenario: Sync is idempotent
- **WHEN** `npm run skills:sync` runs twice on a clean checkout
- **THEN** `git status --short` reports no change

#### Scenario: OpenSpec update preserves the mirror
- **WHEN** `openspec update --force` runs on a clean checkout
- **THEN** `node scripts/check-agent-skills.mjs` exits 0 and the mirrored skills are unchanged

### Requirement: CI fails on drift and missing skills
`node scripts/check-agent-skills.mjs` SHALL exit non-zero, naming the path, when a mirrored file differs from what sync would produce, when an intended skill or an `openspec-*` skill is missing from either tree, when a `.claude/skills` folder is not classified, or when `.agents/skills` has an unexpected entry. A workflow separate from `pr-checks.yml` SHALL run it on pull requests.

#### Scenario: Drift
- **WHEN** a file under `.agents/skills/brand/` is edited by hand
- **THEN** the check exits non-zero and names the file

#### Scenario: Missing skill
- **WHEN** `.agents/skills/slides` or `.claude/skills/slides` is removed
- **THEN** the check exits non-zero

#### Scenario: Missing OpenSpec skill
- **WHEN** `.agents/skills/openspec-explore` is removed
- **THEN** the check exits non-zero

#### Scenario: Unexpected entry
- **WHEN** a folder not in the mirrored list and not `openspec-*` is added under `.agents/skills/`
- **THEN** the check exits non-zero

#### Scenario: Junk files
- **WHEN** `.DS_Store` or `Thumbs.db` exists in either tree
- **THEN** the check ignores it and exits 0

#### Scenario: Clean tree
- **WHEN** the check runs on the branch
- **THEN** it exits 0
