# Tasks

## 1. Mirror

- [x] 1.1 Restore the seven design skills in `.agents/skills/` from `razs_ai`. Verify `ls .agents/skills` lists them plus six `openspec-*` and `.openspec-target`.
- [x] 1.2 Add `scripts/sync-agent-skills.mjs` and the `skills:sync` / `skills:check` root scripts. Verify a second `npm run skills:sync` leaves `git diff -- .agents` empty.

## 2. Check

- [x] 2.1 Rewrite `scripts/check-agent-skills.mjs`. Verify exit 0 on the branch and non-zero for: edited mirror file, missing mirrored skill (either tree), missing `openspec-*`, unexpected `.agents/skills` folder; exit 0 with seeded `.DS_Store`.
- [x] 2.2 Keep `.github/workflows/agent-skills-check.yml` (ubuntu, `contents: read`, no secrets). Verify the workflow passes on the pull request.

## 3. Final verification

- [x] 3.1 Run `openspec update --force`; verify no diff and the check still passes.
- [x] 3.2 Run `npm ci && npm run lint`, `node scripts/check-docs.mjs` and `openspec validate consolidate-agent-skills --strict`; verify all exit 0.

## 4. Gates

- [x] 4.1 Archive the change after merge (PR #145; owner acceptance recorded in Odoo on 2026-12-04).
