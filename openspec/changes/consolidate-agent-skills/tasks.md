# Tasks

## 1. Baseline

- [ ] 1.1 Record the discovery sets with `find .claude/skills .claude/commands -type f | sort` and `ls -A .agents/skills`. Verify that the baseline files exist and list 15 `.claude/skills` folders.

## 2. Remove duplicates

- [ ] 2.1 Delete `.agents/skills/{banner-design,brand,design,design-system,slides,ui-styling,ui-ux-pro-max}` with `git rm -r`. Verify that `ls -A .agents/skills` shows only `.openspec-target` and six `openspec-*` folders, and that the `.claude/skills` file list equals the baseline.
- [ ] 2.2 Run `openspec update --force`. Verify that `git status --short` shows no change under `.agents` or `.claude`.

## 3. Regression check

- [ ] 3.1 Add `scripts/check-agent-skills.mjs` with `node:fs` only: fail with the folder name for any `.agents/skills` entry that is not `openspec-*` or `.openspec-target`. Verify exit 0 on the branch, and non-zero after `mkdir .agents/skills/brand` (remove it afterwards).
- [ ] 3.2 Add `.github/workflows/agent-skills-check.yml` running the script on pull requests. Do not edit `pr-checks.yml`. Verify the workflow passes on the pull request, and that a throwaway commit adding `.agents/skills/brand/.gitkeep` fails it.

## 4. Final verification

- [ ] 4.1 Run `npm run lint`, `npm run typecheck` and `openspec validate consolidate-agent-skills --strict`. Verify all exit 0, and that a Claude Code session still lists the seven design skills and the `openspec-*` skills.
