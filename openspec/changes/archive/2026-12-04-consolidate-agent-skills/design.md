## Context

Evidence:
- Codex docs (developers.openai.com/codex/skills): Codex scans `.agents/skills` from the working directory up to the repository root. It does not read `.claude/skills`. The same page says Codex follows symlinked skill folders.
- Claude Code docs (code.claude.com/docs/en/skills): project skills live in `.claude/skills/<name>/SKILL.md`; an entry may be a symlink to a directory. Claude Code does not read `.agents/`.
- Git on Windows defaults to `core.symlinks=false`, so a committed symlink is checked out as a plain text file holding the target path. Both agents would then see a broken skill.
- OpenSpec 1.13.1 writes only `.claude/skills/openspec-*`, `.claude/commands/opsx/*` and `.agents/skills/openspec-*` plus `.agents/skills/.openspec-target`. `openspec update --force` left the mirrored folders untouched and produced no diff.
- Before this change the seven design skills were byte-identical in both trees except `ui-ux-pro-max/SKILL.md` (heading and `.claude/skills/` versus `.agents/skills/` script paths).

## Goals / Non-Goals

**Goals:** same intended skills in both agents; one place to edit; fresh-clone and cross-platform; CI catches drift and missing skills.

**Non-Goals:** syncing or changing `openspec-*`; touching `.claude/commands`, `deploy`, `CLAUDE.md`, `docs/`, `pr-checks.yml`.

## Decisions

1. **Canonical `.claude/skills/` plus a committed, generated mirror in `.agents/skills/`.** No single path is read by both tools, so a single physical source is impossible without links.
   - Rejected, symlinks: both tools support them, but Windows checkouts break them, and the owner excluded fragile symlinks.
   - Rejected, gitignored mirror generated on install: needs a post-clone step and personal tooling; Codex would see nothing on a fresh clone.
   - Rejected, neutral source dir (for example `skills/`): adds a third copy of the data and a tree that neither agent reads, with no gain over using the Claude tree as source.
   - Rejected, keep copies and only add a drift check: contributors would still edit two trees by hand.
2. **Sync script, stdlib only.** `scripts/sync-agent-skills.mjs` deletes and recopies each mirrored skill, then rewrites `.claude/skills/` to `.agents/skills/` in `SKILL.md` only. Other files reference `.claude/` generically and were already identical in both trees.
3. **Explicit skill lists.** `MIRRORED_SKILLS` and `CLAUDE_ONLY_SKILLS` live in the sync script. The check fails on any `.claude/skills` folder that is neither listed nor `openspec-*`, so a new skill forces a conscious decision.
4. **Check = expected mirror versus actual bytes.** It reuses the sync script's `expectedMirror()`, so it cannot disagree with sync. OS and Python junk (`.DS_Store`, `Thumbs.db`, `__pycache__`, `*.pyc`) is ignored.
5. **`openspec-*` excluded from sync, checked for presence in both trees.** They are generator-owned and differ by invocation syntax on purpose.

## Risks / Trade-offs

- **[Contributor edits the mirror]** The check fails with a message naming the file and the fix command.
- **[Upstream installer rewrites `.agents/skills`]** The check fails; rerun `npm run skills:sync` after editing the canonical tree.
- **[Heading drift in Codex `ui-ux-pro-max`]** The heading now matches the Claude one; harmless.
- **[Not tested]** A live Codex or Claude session listing the skills; evidence is the vendors' documentation.
