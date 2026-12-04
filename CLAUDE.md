# FlowLedger — Claude Code Guide

@AGENTS.md

## Claude Code specifics

The rules above live in `AGENTS.md`, the single source shared with other coding agents (Claude Code does not read `AGENTS.md` natively when a `CLAUDE.md` exists, so this file imports it). Do not copy rules into this file.

- Slash commands: `.claude/commands/` (`/fix-issue`, `/review`, `/opsx:*` for the OpenSpec workflow); skills: `.claude/skills/`; reviewer agents: `.claude/agents/` (`code-reviewer`, `security-auditor`); condensed always-loaded checklists: `.claude/rules/`.
- The Bash guard hook `.claude/hooks/validate-bash.sh` blocks `.env` writes and shared-history force-pushes.
- Workspace guides (`apps/*/CLAUDE.md`, `database/CLAUDE.md`, `packages/shared/CLAUDE.md`) load when you work in those folders.
