# Tasks

## 1. Baseline

- [x] 1.1 Record the discovery sets with `find .claude/skills .claude/commands -type f | sort` and `ls -A .agents/skills`. Verify that the baseline files exist and list 15 `.claude/skills` folders.

## 2. Remove duplicates

- [x] 2.1 Delete `.agents/skills/{banner-design,brand,design,design-system,slides,ui-styling,ui-ux-pro-max}` with `git rm -r`. Verify that `ls -A .agents/skills` shows only `.openspec-target` and six `openspec-*` folders, and that the `.claude/skills` file list equals the baseline.
- [x] 2.2 Run `openspec update --force`. Verify that `git status --short` shows no change under `.agents` or `.claude`.

## 3. Regression check

- [x] 3.1 Add `scripts/check-agent-skills.mjs` with `node:fs` only: ignore `.DS_Store` and `Thumbs.db`; fail naming any `.agents/skills` entry that is not a directory `openspec-*` or the file `.openspec-target`. Verify exit 0 on the branch, non-zero after `mkdir .agents/skills/brand`, and exit 0 with a seeded `.DS_Store` (remove seeds afterwards).
- [x] 3.2 Add `.github/workflows/agent-skills-check.yml` running the script on pull requests to `razs_ai` and `main`, with `contents: read`, checkout and Node 22 only (no `npm ci`). Do not edit `pr-checks.yml`. Verify the workflow passes on the pull request, and that a throwaway commit adding `.agents/skills/brand/.gitkeep` fails it.

## 4. Final verification

- [x] 4.1 Run `npm run lint`, `npm run typecheck` and `openspec validate consolidate-agent-skills --strict`. Verify all exit 0, and that the `.claude` file list diff against the baseline is empty.

## 5. Gates

- [ ] 5.1 Owner confirms the Codex compatibility trade-off (recorded in Odoo #209) before merge.
- [ ] 5.2 Archive the change after merge.
