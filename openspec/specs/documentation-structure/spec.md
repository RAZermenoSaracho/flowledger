# documentation-structure Specification

## Purpose
Defines where FlowLedger documentation lives, which audience each part serves, and the checks that keep documentation references accurate and safe to publish from a public repository.

## Requirements

### Requirement: Documentation index
The repository SHALL provide `docs/README.md` as the single documentation index. It SHALL list every Markdown document under `docs/`, grouped by folder, and SHALL state each folder's audience (public-developer, internal-developer, or operations) and sensitivity (`public-safe` or `internal`), and per file wherever a file differs from its folder.

#### Scenario: Every document is indexed
- **WHEN** a Markdown file exists anywhere under `docs/`
- **THEN** `docs/README.md` links to it

#### Scenario: Audience is discoverable
- **WHEN** a reader opens `docs/README.md`
- **THEN** each top-level `docs/` folder is shown with exactly one audience and one sensitivity

### Requirement: Audience separation
Documentation SHALL be classified by sensitivity, not only by folder. `public-safe` documents contain no internal infrastructure and could be published as they are. `internal` documents are repository-only. Domain, architecture and API documents SHALL be written public-safe. The public-developer reference lives in `docs/api/`; other public-safe documents are allowed elsewhere. `docs/operations/` is `internal` but generic. No tracked file SHALL contain secrets, credentials, private hostnames, absolute machine paths, process-manager names, private IP addresses, backup locations or personal infrastructure details. Owner-specific operational detail SHALL live only in untracked local files.

#### Scenario: Public folder is allowlistable
- **WHEN** a publishing tool includes only `docs/api/`
- **THEN** it contains all public API and MCP reference content and no internal design or operations content

#### Scenario: Sensitivity is declared
- **WHEN** a reader opens `docs/README.md`
- **THEN** every folder shows `public-safe` or `internal`, and any file that differs from its folder is called out

#### Scenario: Operations docs stay generic
- **WHEN** `docs/operations/` is searched for private domains, home-directory paths, IP addresses or process names
- **THEN** no match is found

### Requirement: One canonical location per topic
Each behavior, procedure or reference topic SHALL be described in exactly one document. Other documents, including the README and agent instruction files, SHALL link to that document instead of restating it. A short summary of at most three sentences with a link is allowed.

#### Scenario: Topic restated elsewhere
- **WHEN** the same rule or procedure appears in full in two tracked Markdown files
- **THEN** the duplicate is replaced by a link to the canonical document

### Requirement: Domain-oriented layout and naming
Product behavior documentation SHALL be organized under `docs/domains/<domain>/` (or `docs/domains/<domain>.md` for a single-page domain) matching the API module boundaries. File and folder names SHALL be lowercase kebab-case, with `README.md` as each folder's overview. A document SHALL cover one topic, and SHALL NOT be created for functionality that does not exist.

#### Scenario: New domain page
- **WHEN** a contributor documents a new behavior of an existing domain
- **THEN** it goes into that domain's folder under a kebab-case name, and the folder's `README.md` and `docs/README.md` link to it

### Requirement: Accurate README scope
`README.md` SHALL describe what FlowLedger is, its current features, a working quick start, common commands, and links to `docs/README.md`, the public API and the contribution workflow. It SHALL NOT contain roadmap lists, backlog or tracker references, agent rules, provider internals, or the full environment-variable reference. Every command it shows SHALL exist in a `package.json` script or be a standard tool command.

#### Scenario: README commands are real
- **WHEN** each `npm run <script>` shown in `README.md` is compared with the root and workspace `package.json` scripts
- **THEN** every script exists

### Requirement: Automated documentation reference check
`npm run docs:check` SHALL exit non-zero when any tracked Markdown file outside `openspec/changes/` and vendored skill folders contains a relative link to a missing file, or when any tracked file contains a backticked `docs/...` path that does not exist. The pull-request checks workflow SHALL run it.

#### Scenario: Broken link fails the check
- **WHEN** a Markdown file links to a `docs/` page that does not exist
- **THEN** `npm run docs:check` exits non-zero and names the file and the missing target

#### Scenario: Clean tree passes
- **WHEN** all references resolve
- **THEN** `npm run docs:check` exits 0

#### Scenario: Runs on pull requests
- **WHEN** a pull request targets the integration or release branch
- **THEN** the PR checks workflow runs `npm run docs:check` and fails the run if it fails
