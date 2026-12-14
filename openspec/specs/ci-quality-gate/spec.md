# ci-quality-gate Specification

## Purpose
Defines the GitHub-hosted CI quality gate that every pull request into `razs_ai` or `main` and every push to `main` must pass before a commit is mergeable or deployable to production.

## Requirements

### Requirement: Backend, frontend and migration checks run in GitHub-hosted CI
Every pull request into `razs_ai` or `main`, and every push to `main`, SHALL run on GitHub-hosted runners: lint, typecheck of every workspace, build of every workspace, shared, API (including the Docker-backed integration and e2e suites), web and database QA tests, the responsive suite, the documentation, workflow-policy, script, deploy-script and OpenSpec checks, a Prisma migration check, and a production-dependency audit. Secret scanning is a repository setting (GitHub-native secret scanning with push protection), not a CI job.

#### Scenario: Failing API integration test
- **WHEN** a change makes an existing API integration test fail
- **THEN** the integration job fails and the aggregate gate job fails

#### Scenario: Push to main
- **WHEN** a commit is pushed or merged to `main`
- **THEN** the same jobs run on that commit, and the production poller sees them in the commit's check runs

### Requirement: Migrations are validated on an ephemeral database
CI SHALL apply every Prisma migration to an empty ephemeral Postgres with `prisma migrate deploy`, SHALL fail when `prisma migrate diff` between the migration history and `schema.prisma` is not empty, and SHALL apply the head migrations on top of a database already migrated to the base revision's migration set (this checks that the migrations apply in order; schema agreement is the drift check's job). The upgrade check SHALL fail when the base revision cannot be fetched, except for a push with no previous revision, where it is skipped with a warning.

#### Scenario: Schema changed without a migration
- **WHEN** `schema.prisma` differs from what the migrations produce
- **THEN** the migration job fails

#### Scenario: Migration that fails on an empty or upgraded database
- **WHEN** a migration errors on a clean database or on the base branch's schema
- **THEN** the migration job fails

### Requirement: One aggregate check gates merges and deploys
A final `gate` job SHALL run `if: always()`, depend on every other job, and fail unless every dependency concluded `success`, so a failed, skipped-by-failure or cancelled dependency can never read as green. Repository rules for `main` and `razs_ai` SHALL require `gate`, and the production host SHALL list it in `REQUIRED_CHECKS` alongside `docs`.

#### Scenario: Cancelled job
- **WHEN** any job of the `main` workflow is cancelled
- **THEN** the commit's check runs contain a non-success conclusion and the host does not deploy that commit

#### Scenario: Superseded main run
- **WHEN** a second push to `main` arrives while the first run is in progress
- **THEN** the first run is not cancelled

#### Scenario: Skipped dependent
- **WHEN** a job fails and its dependents are skipped
- **THEN** the failing job and `gate` are non-success, so the commit is not deployable

### Requirement: Dependency audit is advisory until the baseline is clean
The `security` job SHALL run `npm audit --omit=dev --audit-level=high` and report advisories without failing the gate while the production-dependency baseline has high or critical advisories; it SHALL become blocking once the baseline is clean.

#### Scenario: Existing advisories
- **WHEN** the audit reports high advisories on the current tree
- **THEN** the `security` job still concludes `success` and the log lists the advisories

### Requirement: Gaps and exclusions are documented
`docs/development/testing.md` SHALL contain a coverage matrix naming, for each area, the job that covers it, and SHALL list deliberate exclusions with reasons.

#### Scenario: Reviewing coverage
- **WHEN** a maintainer opens the matrix
- **THEN** every area is mapped to a CI job or listed as an exclusion with its reason
