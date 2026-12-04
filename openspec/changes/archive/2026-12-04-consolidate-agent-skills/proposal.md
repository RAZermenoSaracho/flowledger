## Why

Odoo #209. Seven design skills (about 170 files) are duplicated between `.claude/skills/` and `.agents/skills/`, so every upstream refresh is applied twice and the copies can drift. The owner rejected removing them from Codex: every developer must get the same intended repository skills in Claude Code and in Codex.

## What Changes

- `.claude/skills/` is the single canonical source of the seven design skills (`banner-design`, `brand`, `design`, `design-system`, `slides`, `ui-styling`, `ui-ux-pro-max`).
- Add `scripts/sync-agent-skills.mjs` (`npm run skills:sync`): regenerates the Codex copies under `.agents/skills/` from the canonical tree, rewriting `.claude/skills/` to `.agents/skills/` in each `SKILL.md`. The mirror is committed, so fresh clones need no install step.
- Rewrite `scripts/check-agent-skills.mjs` (`npm run skills:check`): fails on a missing intended skill in either tree, on mirror drift, on a skill folder that is not classified, and on unexpected `.agents/skills` entries. `openspec-*` skills are generator-owned: checked for presence in both trees, never compared or synced.
- Keep `.github/workflows/agent-skills-check.yml` running the check on pull requests.

## Capabilities

### New Capabilities
- `agent-skill-layout`: which skills both agents see, how the Codex copies are produced, and the checks that enforce it.

### Modified Capabilities

None. ESLint ignores for both trees stay valid.

## Compatibility

Both agents keep every skill. Claude Code still reads `.claude/skills/` and `.claude/commands/`; Codex still reads `.agents/skills/`. No design skill, OpenSpec skill or `/opsx` command is removed for either agent. The only content change is the path rewrite in the Codex `SKILL.md` files (command examples now name `.agents/skills/...`). The Claude-only `deploy` skill stays Claude-only by explicit listing.

## Impact

- Added: `scripts/sync-agent-skills.mjs`, `skills:sync` and `skills:check` root scripts.
- Changed: `scripts/check-agent-skills.mjs`; Codex `SKILL.md` of `banner-design`, `design`, `ui-ux-pro-max` (path rewrite; the Codex `ui-ux-pro-max` heading now equals the Claude one).
- Untouched: `.claude/**`, `CLAUDE.md`, `docs/`, `pr-checks.yml`, `eslint.config.js`.
