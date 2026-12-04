---
name: deploy
description: How FlowLedger production deploys are triggered and what must be true before one — the generic trigger flow only; host-specific details are not in this repo
---

# Deploy

Canonical documentation: [`docs/operations/deployment.md`](../../../docs/operations/deployment.md) (release trigger, deploy order, notification worker, backups) and [`docs/development/workflow.md`](../../../docs/development/workflow.md#release-promotion) (promotion rules).

## Trigger flow

```
push to `main`
  → .github/workflows/deploy-prod.yml (self-hosted runner)
  → a deploy script that lives outside this repository
```

The repository has no Dockerfile, process-manager config or compose file. `deploy-prod.yml` has no build or test gate of its own, and pull-request CI does not run lint, the API or shared typecheck, or the unit and integration tests. Run `npm run typecheck`, `npm run lint`, `npm run test` and `npm run docs:check` yourself before a change reaches `main`.

## What this skill does not cover

The external deploy script, hostnames, paths, process names and ports are deployment-specific and deliberately not recorded here. If `CLAUDE.local.md` exists on your clone it may describe them; otherwise ask the owner.

## Constraints

- Pushing to `main` triggers a real production deployment, a hard-to-reverse shared-system action. Never push to `main` without the owner's explicit approval for that specific promotion; a prior approval does not carry forward to a new push.
- Work happens on `razs_ai`; promoting it to `main` is a separate, explicit step the owner drives.
- Before any production deploy or migration, back up production: a custom-format database dump, the current production commit, the process-manager state and rollback notes. Staging is disposable and needs no backup before deploys, migrations, QA seeding or cleanup. Never delete existing backups.
- Skipping CI with `[skip ci]` is allowed only for documentation-only promotions and only with explicit owner approval for that promotion.
