# Design

## Context

Current documentation inventory, from a read-only audit on 2026-12-04 at razs_ai `5afde6f7`:

| File | Lines | Audience today | Problem |
|---|---|---|---|
| `README.md` | 448 | mixed | Duplicates `PROVIDER_SYNC` (Syncfy, webhooks, import pipeline at 135-246), the env table and run commands. Code blocks are mangled (271-408). Lists stale commands: no `dev:worker`, `start:worker`, `format` or `test:responsive`, and says `start` runs no worker. The docs index omits `NOTIFICATION_MODELS`, `PUBLIC_API` and `qa/`. Also contains a "Future Vision" roadmap, Odoo references and an agent branch policy. |
| `docs/DOMAIN_LOGIC.md` | 408 | internal-dev | Ten domains in one file: groups 5-21, categories 22-38, transactions 39-85, shared expenses 86-160, debts 161-180, settlements 181-249, credit cards 250-293, reports 294-349, holdings 350-378, notifications 379-408. |
| `docs/DATA_MODEL.md` | 655 | internal-dev | Coherent schema reference. `database/CLAUDE.md:52-78` holds a smaller, drifting copy of it. |
| `docs/AUTH_FLOW.md` | 318 | internal-dev | Sessions (5-258) mixed with API keys, MCP OAuth and OAuth providers (259-304). |
| `docs/PROVIDER_SYNC.md` | 233 | internal-dev/ops | Adapter (5-27), Syncfy (28-223) and market data (224-233). |
| `docs/NOTIFICATION_MODELS.md` | 207 | internal-dev/ops | Model behavior (5-170), deployment (171-195) and MCP tools (196-207). |
| `docs/PUBLIC_API.md` | 188 | public-dev | REST `/v1`, MCP tools and a Grok example. This is the only public-facing doc. |
| `docs/TESTING.md` | 298 | internal-dev | Generic test architecture mixed with this machine's Vagrant VM (122-175). |
| `docs/qa/DEBTS_UI_QA.md` | 119 | QA | Reusable manual QA guide plus dated smoke results (98-119). |

Agent instruction files (`CLAUDE.md` files, `.claude/*`) are handled by `portable-agent-workflow`, except for their link lines. About 190 vendored design and OpenSpec skill Markdown files under `.agents/skills` and `.claude/skills` are tooling, not documentation, and are out of scope.

There are no gaps that need new behavior docs beyond these:
- browser push, which has only an env paragraph and a spec today;
- account management basics;
- a background-jobs overview;
- consolidated security principles.

Dashboard and profile have no standalone docs, but their behavior is covered by reports and identity, so no pages are invented for them.

## Goals / Non-Goals

**Goals:**
- One canonical, discoverable page per topic, organized by audience, then domain.
- Preserve content: move and split rather than rewrite. Fix only verified stale statements.
- Make references machine-checked.

**Non-Goals:**
- No docs site, search or framework, and no publishing pipeline (#152).
- No new user guides.
- No rewriting of archived OpenSpec changes.
- No restructuring of `openspec/specs/`.

## Decisions

### D1. Target tree

```text
docs/
  README.md                         index, audience legend, maintenance rules
  architecture/                     [internal-developer]
    overview.md                     monorepo, processes (api, worker, web), request lifecycle, key decisions
    data-model.md                   Prisma model reference
    background-jobs.md              table of scheduled/queued jobs, linking to the canonical pages
    security.md                     ownership scoping, secrets, webhook HMAC, no bank credentials
  domains/                          [internal-developer]
    accounts/
      README.md                     account types, balances, archiving, multi-currency display
      credit-cards.md               periods, billing, reminders
      holdings.md                   holdings and valuation rules
    transactions/
      README.md                     lifecycle, date/time, currency, balance effects
      categories.md                 categories and expense offsets
      corrections-and-relations.md  corrections audit and transaction relations
      imports.md                    imported-transaction review workflow
    sharing/
      README.md                     groups, membership, user blocking
      shared-expenses.md            participants, consent, ownership, edits, deletion, debt direction
      debts-and-settlements.md      debts, settlement request/approval/rejection/direct/batch
      settlement-hiding-and-reversal.md
    reports.md                      reporting currency, summary, category, cashflow, overview
    notifications/
      README.md                     in-app notifications, card reminders, contributions
      push.md                       browser push: scope, generic payload, click-through, mobile view
      notification-models.md        scripts, rules, sandbox, queue, lifecycle, retention, ingest
    identity/
      authentication.md             password and Google sign-in, sessions, refresh, requireAuth
      api-keys-and-oauth.md         personal API keys, MCP OAuth server, OAuth providers
  integrations/                     [internal-developer]
    README.md                       provider adapter and the import staging model
    syncfy.md                       lifecycle, widget, webhooks, availability gate, scheduler
    market-data.md                  Binance, Frankfurter, Twelve Data
  api/                              [public-developer, public-safe]  the public-developer reference
    README.md                       authentication, querying, errors and limits, decimal strings
    rest-v1.md                      /v1 endpoints, create transaction, holdings, contributions
    mcp.md                          MCP tools (personal, group, notification models), Grok example
  development/                      [internal-developer]
    README.md                       prerequisites, setup, commands, environment variables
    testing.md                      test architecture, placement, coverage, Docker, responsive suite
    manual-qa/debts-ui.md           reusable Debts UI QA guide
    (workflow.md, code-style.md     added by portable-agent-workflow)
  operations/                       [operations, internal, generic only]
    deployment.md                   release trigger, migrate/build/restart order, worker, health, backup-before-migrate
  PUBLIC_API.md                     one-line pointer to api/README.md (external links)
```

Rationale:
- The domains follow the `apps/api/src/modules` boundaries.
- `identity` groups the auth, users, apiKeys and oauth modules.
- `sharing` groups the groups, shared-expenses and debts modules.
- `reports` stays a single page because it is only 55 lines.
- Folders are at most three levels deep.

Alternatives considered:
- **Audience folders only** (`internal/`, `public/`): rejected, because domains would still be buried in large files.
- **One file per API module**: rejected, because it creates artificial pages for thin modules such as currencies and users.

### D2. File-by-file migration map

| Source (lines) | Target | Action |
|---|---|---|
| `DATA_MODEL.md` (all) | `architecture/data-model.md` | move |
| `database/CLAUDE.md` 52-78 | link to `architecture/data-model.md` | retire the duplicate |
| `DOMAIN_LOGIC.md` 5-21 + 138-141 | `domains/sharing/README.md` | split |
| `DOMAIN_LOGIC.md` 22-38 | `domains/transactions/categories.md` | split |
| `DOMAIN_LOGIC.md` 39-73 | `domains/transactions/README.md` | split |
| `DOMAIN_LOGIC.md` 74-85 | `domains/transactions/corrections-and-relations.md` | split |
| `DOMAIN_LOGIC.md` 86-137, 142-160 | `domains/sharing/shared-expenses.md` | split |
| `DOMAIN_LOGIC.md` 161-230, 244-249 | `domains/sharing/debts-and-settlements.md` | split |
| `DOMAIN_LOGIC.md` 231-243 | `domains/sharing/settlement-hiding-and-reversal.md` | split |
| `DOMAIN_LOGIC.md` 250-293 | `domains/accounts/credit-cards.md` | split |
| `DOMAIN_LOGIC.md` 294-349 | `domains/reports.md` | split |
| `DOMAIN_LOGIC.md` 350-378 | `domains/accounts/holdings.md` | split |
| `DOMAIN_LOGIC.md` 379-408 | `domains/notifications/README.md` | split |
| `AUTH_FLOW.md` 1-258, 305-318 | `domains/identity/authentication.md` | split |
| `AUTH_FLOW.md` 259-304 | `domains/identity/api-keys-and-oauth.md` | split |
| `PROVIDER_SYNC.md` 1-27 + README 135-181 | `integrations/README.md` | merge (README copy dropped) |
| `PROVIDER_SYNC.md` 28-223 + README 182-229 | `integrations/syncfy.md` | merge (README copy dropped) |
| `PROVIDER_SYNC.md` 224-233 | `integrations/market-data.md` | split |
| README 230-246 | `domains/transactions/imports.md` | move |
| `NOTIFICATION_MODELS.md` 1-170 | `domains/notifications/notification-models.md` | split |
| `NOTIFICATION_MODELS.md` 171-195 | `operations/deployment.md` | merge with the generic part of the deploy skill |
| `NOTIFICATION_MODELS.md` 196-207 | `api/mcp.md` | merge |
| `PUBLIC_API.md` 1-21, 102-113, 124-144 | `api/README.md` | split |
| `PUBLIC_API.md` 22-101, 114-123, 170-188 | `api/rest-v1.md` | split |
| `PUBLIC_API.md` 145-169 | `api/mcp.md` | split |
| `TESTING.md` 1-121, 176-298 | `development/testing.md` | move; Docker described generically ("a reachable Docker daemon; set `DOCKER_HOST`/`TESTCONTAINERS_HOST_OVERRIDE` when remote") |
| `TESTING.md` 122-175 (Vagrant VM) | local `CLAUDE.local.md` | move out of the repo (machine-specific) |
| `qa/DEBTS_UI_QA.md` 1-97 | `development/manual-qa/debts-ui.md` | move |
| `qa/DEBTS_UI_QA.md` 98-119 (dated smoke results) | — | retire; history stays in git and the PR |
| README 26-126, CLAUDE.md 75-86 | `architecture/overview.md` | merge |
| README 247-270, CLAUDE.md constraints (security) | `architecture/security.md` | merge; CLAUDE.md links here |
| README 271-408, CLAUDE.md 31-74 | `development/README.md` | merge; env table canonical here, cross-checked against `apps/api/src/config/env.ts` and `.env.example` |
| README 16-25, 127-134, 409-420 | new README | rewritten |
| README 421-434 (branch strategy) | `development/workflow.md` | moved by `portable-agent-workflow` |
| README 435-448 (Future Vision) | — | retire; the backlog lives in the external tracker |

### D3. New documents (genuine gaps only)

| Document | Content source |
|---|---|
| `docs/README.md` | the index |
| `architecture/background-jobs.md` | a short table linking to canonical pages |
| `architecture/security.md` | consolidated from existing statements |
| `domains/accounts/README.md` | from the `account-identity`, `multi-currency-balances` and `account-form-view` specs and the accounts module |
| `domains/notifications/push.md` | from `openspec/specs/browser-push-notifications` and the push module |

Every fact in these documents is taken from existing specs or code, never invented.

### D4. Audience and sensitivity model

`docs/README.md` declares, per folder (and per file where it differs), both an audience and a sensitivity: `public-safe` (no internal infrastructure, could be published as is) or `internal` (repository-only). No front-matter is needed. `architecture/`, `domains/`, `integrations/` and `api/` are written public-safe. `development/` is public-safe except where noted. `operations/` is `internal` but generic. #152 can allowlist `docs/api/` for publishing, and may later add other public-safe folders. The repository is public, so owner hostnames, paths, process-manager names, IP addresses and backup locations go only to the untracked local instructions.

### D5. Reference migration

1. Move with `git mv`, so blame and history follow the file.
2. Then split, using commits ordered "move" then "split", so reviewers can diff the content.
3. Update references:
   - all `docs/` mentions in `README.md`, `CLAUDE.md`, `apps/*/CLAUDE.md`, `database/CLAUDE.md` and `packages/shared/CLAUDE.md`;
   - `.claude/{rules,commands,agents,skills}`;
   - `.github`;
   - the 31 test comments.
4. Convert backticked doc references in docs to real relative links where they act as navigation.
5. Exclude `openspec/changes/archive/` from the check: it is immutable history.
6. Keep only the `docs/PUBLIC_API.md` pointer stub. No other stubs, because nothing outside the repo is known to link to them.

### D6. Reference checker

`scripts/check-docs.mjs` uses only the Node standard library and is roughly 60 lines.

**What it checks:**
- It walks tracked and untracked-unignored text files (Markdown plus source comments), skipping the vendored skill folders, `openspec/changes/` (archived history and active plans that name not-yet-existing paths) and `node_modules`.
- It resolves relative `](path)` targets, ignoring anchors.
- It resolves backticked `docs/...` paths.

**How it reports:** it prints one `file:line -> missing target` line per failure and exits 1.

**Wiring:**
- the root script `docs:check`;
- a separate lightweight `docs` job in `pr-checks.yml` (ubuntu, no install, no build) that runs `node scripts/check-docs.mjs` and `npx --yes @fission-ai/openspec@1.13.1 validate --all --no-interactive`. The existing responsive job is unchanged.

**Alternatives:** lychee and markdown-link-check were rejected because they add a dependency and network checks, and external URLs are not the problem here.

### D7. README target outline (about 120 lines)

1. FlowLedger in one paragraph, plus the hosted app link.
2. Features: accounts and provider imports, transactions, categories, groups and shared expenses, debts, settlements and reversals, reports, holdings, notifications and browser push, notification models, personal API keys, the `/v1` REST API, MCP.
3. Architecture in five lines, linking to `docs/architecture/overview.md`.
4. Quick start with fenced commands: Node 22 (`.nvmrc`), PostgreSQL, `cp .env.example .env`, `npm ci`, `npm run prisma:migrate`, `npm run dev`.
5. Common commands table, with every entry verified against `package.json` (`dev`, `build`, `start`, `typecheck`, `lint`, `test`, `test:coverage`, `test:responsive`, `format`, `prisma:*`), linking to `docs/development/README.md`.
6. Documentation map, linking to `docs/README.md`.
7. Public API and MCP, linking to `docs/api/`.
8. Contributing: the OpenSpec-first workflow and the tests-and-docs Definition of Done, linking to `docs/development/workflow.md`.

## Risks / Trade-offs

- **[Large mechanical diff hides content loss]** Mitigations:
  - make moves via `git mv` in separate commits;
  - a reviewer checks that each source line range lands in exactly one target;
  - `docs:check` must pass.
- **[Split pages lose surrounding context]** Mitigation: each new folder `README.md` gives an overview with links, and pages link to related pages.
- **[External links to old paths break]** Mitigation: the `PUBLIC_API.md` stub. Other docs were never published.
- **[Conflicts with in-flight work]** Mitigations:
  - task isolation means no other branch is active;
  - implement in one short window and rebase once.
- **[Checker false positives on code comments]** Mitigation: it only checks the backticked `docs/` prefix, which is an unambiguous pattern.

## Migration Plan

- The work is a docs-only PR into `razs_ai`. CI covers `docs:check` and the existing responsive job.
- Promotion to `main` is a docs-only change with `[skip ci]`, after owner acceptance.
- Rollback is a single revert of the merge commit, which leaves no runtime impact.
