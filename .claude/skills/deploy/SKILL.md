---
name: deploy
description: How FlowLedger production deploys are triggered and what must be true before one — the generic trigger flow only; host-specific details are not in this repo
---

# Deploy

Canonical documentation: [`docs/operations/deployment.md`](../../../docs/operations/deployment.md) (release trigger, deploy order, notification worker, backups) and [`docs/development/workflow.md`](../../../docs/development/workflow.md#release-promotion) (promotion rules).

## Trigger flow

```
merge to `main` (does not deploy)
  → CI passes on the merge commit
  → owner pushes a signed annotated `prod-*` tag on that commit
  → host launchd poller verifies it and runs a deploy script that lives outside this repository
```

The repository has no Dockerfile, process-manager config or compose file. The deployer checks the signature, `main` ancestry and the commit's CI checks only. Pull-request CI runs lint, typecheck, build, unit and integration tests, the migration check, the responsive suite and the docs check; `gate`, `docs` and `responsive` are required to merge ([what CI covers](../../../docs/development/workflow.md#what-ci-covers)).

## What this skill does not cover

The external deploy script, hostnames, paths, process names and ports are deployment-specific and deliberately not recorded here. If `CLAUDE.local.md` exists on your clone it may describe them; otherwise ask the owner.

## Constraints

- A merge to `main` no longer deploys; a pushed signed `prod-*` tag does, a hard-to-reverse shared-system action. Only the owner signs and pushes tags (repository admins only); tags are immutable and are never updated or deleted. Never promote to `main` or tag without the owner's explicit approval for that specific promotion; a prior approval does not carry forward. A rejected or failed tag is never retried: a fix needs a new tag name.
- Work happens on `razs_ai`; promoting it to `main` is a separate, explicit step the owner drives.
- Before any production deploy or migration, back up production: a custom-format database dump, the current production commit, the process-manager state and rollback notes. Staging is disposable and needs no backup before deploys, migrations, QA seeding or cleanup. Never delete existing backups.
- Skipping CI with `[skip ci]` is allowed only for documentation-only promotions and only with explicit owner approval; the deployer waits for the commit's checks.
