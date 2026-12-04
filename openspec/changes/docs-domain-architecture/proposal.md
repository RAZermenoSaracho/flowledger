# Proposal

## Why

FlowLedger's documentation is organized by file history rather than by audience or domain. Seven large files in a flat `docs/` folder (`DOMAIN_LOGIC.md` alone covers ten domains in 408 lines) mix public API reference, internal design, and operations. The 448-line README duplicates `docs/PROVIDER_SYNC.md`, lists stale commands and env vars, and contains a roadmap and tracker references that belong elsewhere. Docs cross-reference each other only through backticked path text, so nothing detects broken references. The repository is public, so internal operational detail has to be kept generic. This change is the preparatory slice of Odoo #208. It gives the separate public portal initiative (#152) a clean, allowlistable source tree, but does not build the portal.

## What Changes

- Replace the flat `docs/*.md` files with a domain tree, defined in design.md:
  - `docs/README.md`, an index that states each folder's audience and sensitivity (`public-safe` or `internal`);
  - `architecture/`;
  - `domains/{accounts,transactions,sharing,notifications,identity}/` and `domains/reports.md`;
  - `integrations/`;
  - `api/`, the public-developer folder;
  - `development/`;
  - `operations/`, internal but generic.
- Split, merge, move or retire every existing doc according to the file-by-file migration map in design.md. Content moves rather than being rewritten. The exceptions are stale statements fixed in place and the new documents listed in design.md.
- Rewrite `README.md` as a short, accurate entry point. It covers:
  - what FlowLedger is and its current features;
  - a quick start with fenced commands;
  - a commands summary and a documentation map;
  - API/MCP pointers and contribution basics.

  Syncfy internals, env tables, the roadmap ("Future Vision"), tracker references and agent rules move out or are retired.
- Update every in-repo reference to moved docs. This includes the root, workspace and `.claude` agent files, plus 31 code comments that point at `docs/TESTING.md`. Archived OpenSpec changes are history and are left untouched.
- Add `npm run docs:check`, a dependency-free Node script. It fails on broken relative Markdown links and on backticked `docs/...` paths that do not exist. Run it in the existing PR checks workflow.
- **BREAKING (documentation paths):** the old `docs/UPPER_CASE.md` paths stop existing. `docs/PUBLIC_API.md` keeps a one-line pointer to `docs/api/README.md`, because a public repository may have external links to it.

## Capabilities

### New Capabilities
- `documentation-structure`: where documentation lives and who it is for, one canonical location per topic, the README scope, naming, and an automated reference check.

### Modified Capabilities
<!-- none: no product behavior changes -->

## Impact

- **Files:** `docs/**`, `README.md`, the root and workspace `CLAUDE.md` link lines, `.claude/{rules,commands,agents,skills}` link lines, 31 test-file comments under `apps/api/src`, a new `scripts/check-docs.mjs`, a root `package.json` script, and one job step in `.github/workflows/pr-checks.yml`.
- **Out of scope:**
  - no product code, API, schema or runtime behavior changes;
  - no production deployment, since docs-only promotions use `[skip ci]`;
  - no docs website or framework (#152).
- **Depends on:** nothing. `portable-agent-workflow` depends on this change, because it links to the new paths.
