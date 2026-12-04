# FlowLedger documentation

Start here. Documentation is organized by audience and sensitivity first, then by domain. The product itself is described in the [repository README](../README.md).

## Audience and sensitivity

Every folder declares who it is for and how sensitive it is:

- **public-safe**: contains no internal infrastructure and could be published as it is.
- **internal**: repository-only. Even internal documents stay generic, because this repository is public: no private hostnames, absolute machine paths, process-manager names, private IP addresses, backup locations or secrets. Owner-specific operational detail lives only in untracked local files.

| Folder | Audience | Sensitivity | Contents |
|---|---|---|---|
| [`api/`](api/README.md) | public developers | public-safe | The public `/v1` REST API and MCP server reference. The only folder written for people outside the project. |
| [`architecture/`](#architecture) | internal developers | public-safe | System layout, data model, background jobs, security principles |
| [`domains/`](#domains) | internal developers | public-safe | Product behavior and business rules, per domain |
| [`integrations/`](#integrations) | internal developers | public-safe | Provider adapter, Syncfy, market data |
| [`development/`](#development) | internal developers | public-safe, except [`manual-qa/debts-ui.md`](development/manual-qa/debts-ui.md) which is internal | Setup, commands, environment variables, workflow, code style, testing, manual QA |
| [`operations/`](#operations) | operations | internal (generic only) | Release trigger, deploy order, worker operations, backups |

## Index

### api

- [Public API](api/README.md): authentication, querying and pagination, decimal-string amounts, errors and limits.
- [REST API v1](api/rest-v1.md): endpoint tables, creating a transaction, holding instruments, account contributions.
- [MCP server](api/mcp.md): tools, the Grok example and the notification-model tools.

### architecture

- [Architecture overview](architecture/overview.md): workspaces, processes, request lifecycle, key decisions.
- [Data model](architecture/data-model.md): every Prisma model and enum.
- [Background jobs](architecture/background-jobs.md): what runs without a user request and where it is documented.
- [Security principles](architecture/security.md): ownership scoping, secrets, webhook HMAC, no bank credentials.

### domains

- Accounts: [overview](domains/accounts/README.md), [credit cards](domains/accounts/credit-cards.md), [holdings](domains/accounts/holdings.md).
- Transactions: [overview](domains/transactions/README.md), [categories](domains/transactions/categories.md), [corrections and relations](domains/transactions/corrections-and-relations.md), [imported-transaction review](domains/transactions/imports.md).
- Sharing: [groups, membership and blocking](domains/sharing/README.md), [shared expenses](domains/sharing/shared-expenses.md), [debts and settlements](domains/sharing/debts-and-settlements.md), [settlement hiding and reversal](domains/sharing/settlement-hiding-and-reversal.md).
- [Reports](domains/reports.md): reporting currency, summary, category, cashflow, financial overview.
- Notifications: [in-app notifications](domains/notifications/README.md), [browser push](domains/notifications/push.md), [notification models](domains/notifications/notification-models.md).
- Identity: [authentication and sessions](domains/identity/authentication.md), [API keys and OAuth](domains/identity/api-keys-and-oauth.md).

### integrations

- [Integrations overview](integrations/README.md): the provider adapter and its capabilities.
- [Syncfy](integrations/syncfy.md): lifecycle, widget, webhooks, availability gate, auto-sync scheduler.
- [Market data](integrations/market-data.md): Binance, Frankfurter, Twelve Data.

### development

- [Development guide](development/README.md): prerequisites, setup, commands, environment variables.
- [Workflow](development/workflow.md): branch model, OpenSpec gate, Definition of Done (tests and documentation), atomic PRs, review gates, release promotion, cleanup.
- [Code style](development/code-style.md): comment standard, file-role structure, naming conventions.
- [Testing](development/testing.md): test architecture, placement, coverage, Docker-backed suites, responsive suite.
- [Debts UI QA](development/manual-qa/debts-ui.md): reusable manual QA guide for the Debts module.

### operations

- [Deployment](operations/deployment.md): release trigger, deploy order, notification worker, backups.
- [CI and runner security](operations/ci-security.md): threat model, repository settings, verification commands, residual risks.
- [Pull-based deploy](operations/pull-deploy.md): signed-tag deploy poller, install, release, rollback, key rotation.

## Maintenance rules

- **One canonical location per topic.** Describe each behavior, procedure or reference once; elsewhere (including the README and agent instruction files) link to it, or give a summary of at most three sentences with a link.
- **Domain layout.** Product behavior goes in `domains/<domain>/` (or `domains/<domain>.md` for a single-page domain), matching the API module boundaries. Do not create a page for functionality that does not exist.
- **Naming.** Lowercase kebab-case file and folder names; `README.md` is a folder's overview.
- **New pages.** Link a new page from its folder's `README.md` and from this index.
- **Declare sensitivity.** Write domain, architecture, integration and API pages public-safe. Keep anything deployment-specific out of the repository.
- **Check references.** Run `npm run docs:check`; it fails on relative links to missing files and on backticked `docs/...` paths that do not exist. The pull-request checks run it.
- **Not a backlog.** Pending work is tracked in the issue tracker, not in Markdown files. Current behavior specifications live in `openspec/specs/` and active proposals in `openspec/changes/`.
