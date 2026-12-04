## ADDED Requirements

### Requirement: Tracked files carry no owner-specific hosts
Tracked configuration, scripts and current-behavior specs SHALL NOT contain the owner's production or staging hostnames, database names or usernames as defaults. Deployment-specific values SHALL come from environment variables or command-line arguments, and examples SHALL use reserved placeholders (`example.com`, `localhost`).

#### Scenario: Tracked tree is clean
- **WHEN** the tracked files outside `openspec/changes/archive` are searched for the owner's domain, the staging database name and the owner's home path
- **THEN** no match is found

### Requirement: Web allowed hosts come from the environment
The web dev and preview server SHALL read its extra allowed hostnames from the comma-separated `WEB_ALLOWED_HOSTS` variable. When the variable is unset or empty, only the Vite defaults (localhost and IP addresses) SHALL be accepted. The server SHALL NOT disable host checking.

#### Scenario: Hosts configured
- **WHEN** `WEB_ALLOWED_HOSTS=app.example.com, dev.example.com` is set
- **THEN** requests with `Host: app.example.com` or `Host: dev.example.com` are served and any other non-local host is rejected

#### Scenario: Variable unset
- **WHEN** `WEB_ALLOWED_HOSTS` is unset
- **THEN** local requests are served and requests with a public hostname are rejected

### Requirement: Cookie domain example is a placeholder
`.env.example` SHALL give `REFRESH_TOKEN_COOKIE_DOMAIN` only as a commented placeholder (`.example.com`); the variable remains optional.

#### Scenario: Optional at startup
- **WHEN** `REFRESH_TOKEN_COOKIE_DOMAIN` is unset
- **THEN** the API starts and sets no domain-scoped presence cookie

### Requirement: Debts QA script takes its target from the environment
The Debts UI QA script SHALL read the web base URL, the allowed database name and the primary viewer username from `QA_BASE_URL`, `QA_DB_NAME` and `QA_VIEWER_USERNAME` (or equivalent flags), with no private default for any of them, and SHALL abort with a usage message when one is missing. It SHALL still refuse to run unless `DATABASE_URL` is on `localhost` or `127.0.0.1` and its database name equals `QA_DB_NAME`, and SHALL refuse a `QA_DB_NAME` that is empty or ends in `prod`/`production`.

#### Scenario: Missing target
- **WHEN** the script runs without `QA_BASE_URL`, `QA_DB_NAME` or `QA_VIEWER_USERNAME`
- **THEN** it aborts before touching the database and names the missing variables

#### Scenario: Non-local or mismatched database
- **WHEN** `DATABASE_URL` points to a non-local host or to a database other than `QA_DB_NAME`
- **THEN** the script refuses to run and prints host and database name, never credentials

#### Scenario: Production-looking name
- **WHEN** `QA_DB_NAME` is `flowledger_prod`
- **THEN** the script refuses to run even if `DATABASE_URL` matches it
