# Deployment

Generic release and operations notes. Host names, paths, process names and backup locations are deployment-specific and are deliberately not recorded in this repository.

## Release trigger

The repository contains no Dockerfile, process-manager configuration or compose file. Production deploys through the signed-tag pull deployer described in [Pull-based deploy](pull-deploy.md): a launchd job on the host verifies an owner-signed `prod-*` tag and runs a deploy script that lives outside the repository and is not versioned here. A merge or push to `main` does not deploy.

- Release steps: merge to `main` through a pull request, wait for the checks on the merge commit to pass, back up production (see Backups), then the owner signs and pushes the tag from the owner machine:

  ```bash
  git tag -s prod-YYYYMMDD-N <sha> -m "release notes"
  git push origin prod-YYYYMMDD-N
  ```

  The host deploys within a few minutes. Rollback, pausing and logs: [Pull-based deploy](pull-deploy.md).
- The deployer gates on the signature, `main` ancestry and the CI checks of the commit, not on lint or unit tests. Run `npm run typecheck`, `npm run lint` and `npm run test` before a change reaches `main`; the pull-request checks run only the docs check and the responsive suite.
- Pushing a signed `prod-*` tag is a real production deployment, and tags are immutable and creatable only by repository admins. Promotions run CI by default; `[skip ci]` requires explicit owner approval because the deployer waits for the checks.
- Work happens on the integration branch; promoting it to `main` is a separate, explicit step.

## Order

The deploy script runs, in order: **migrate, build, API restart, worker restart**, then the web app, and finally persists the process list. The API and the notification worker are independent processes started from the same build. If the process manager has no worker process yet, the script registers one.

## Notification worker

- Entry point: `dist/worker.js`, built from `src/worker.ts` by the API build. Start it from the repository root with `npm run start:worker -w @flowledger/api`. It has no HTTP listener. Root `npm run dev` and `npm run start` run the API, the worker and the web app together.
- Registration settings: a 15 second kill timeout and exponential restart backoff starting at 1 second.
- Before starting, the worker checks schema readiness with `notificationRun.findFirst` and `notificationWorker.count`. Missing tables or columns (`P2021`/`P2022`) log `notification worker: schema not migrated` and the worker **exits 1**; the process supervisor restarts it with backoff. This is why the order above puts migrate first.
- Health: `GET /health/notification-worker` on the API is unauthenticated. It returns **200 `{ "workers": n }`** when at least one worker was seen within 60 s, otherwise **503 `{ "workers": 0 }`**.
- Start, stop or restart the worker independently of the API. Stopping it only pauses processing: the API keeps accepting ingests until queue backpressure applies. Restarting drains durable queued work; crashed in-flight work follows the [recovery rules](../domains/notifications/notification-models.md#lifecycle-and-recovery).

## After a deployment

```bash
curl -fsS http://127.0.0.1:<api-port>/health/notification-worker
```

Expect HTTP 200 and both the API and the worker online in the process manager. Staging uses the same commands from its own checkout, with its own process names and API port.

## Web allowed hosts

Set `WEB_ALLOWED_HOSTS` (comma-separated hostnames) in each environment's `.env` before deploying code that reads it; otherwise the web server accepts only localhost and IPs and every other request gets 403. Verify after the web restart with `curl -sI -H 'Host: <hostname>' http://127.0.0.1:<web-port>/` (200) and an unlisted Host (403).

## Backups

Before any production deployment or migration, take a custom-format `pg_dump` of the production database, record the current production commit, save the process-manager state and write rollback notes. Staging is disposable and needs no backup before deployments, migrations, QA seeding or cleanup.

## Related

- [CI and runner security](ci-security.md): threat model and repository settings for the production host.
- [Pull-based deploy](pull-deploy.md): the signed-tag production deploy: release, rollback, pausing and logs.
- [Development guide](../development/README.md): environment variables and local commands.
- [Notification models](../domains/notifications/notification-models.md): queue, recovery and ingest behavior.
- [Syncfy integration](../integrations/syncfy.md): webhook route and availability gate to configure at the provider.
