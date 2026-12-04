# ci-runner-security Specification

## Purpose
Keeps untrusted code (fork pull requests, third-party changes) from executing on the production self-hosted runner, and limits what that runner can reach if it is ever abused.

## ADDED Requirements

### Requirement: Outside contributors cannot run workflows without owner approval

The repository SHALL require owner approval before any workflow run triggered by an outside contributor's pull request starts.

#### Scenario: Fork pull request opened
- **WHEN** an outside contributor opens a pull request from a fork
- **THEN** no workflow run starts until the owner approves it

### Requirement: Untrusted events never target the production runner

No workflow triggered by `pull_request`, `pull_request_target`, `issue_comment`, or `workflow_run` SHALL use `runs-on: self-hosted` or the production runner label. Only the deploy workflow, triggered by `push` to `main`, MAY target the production runner.

#### Scenario: Workflow inventory check
- **WHEN** the workflow files on `main` are reviewed
- **THEN** the only job that targets the self-hosted runner is the deploy job, and its trigger is `push` on `main`

#### Scenario: Deploy guarded against other refs and repositories
- **WHEN** the deploy workflow is started for a ref other than `main` or from a repository other than the canonical one
- **THEN** the deploy job is skipped

### Requirement: Workflows use least-privilege tokens and pinned actions

Every workflow SHALL declare explicit `permissions` (read-only unless a job needs more), the repository default workflow token SHALL be read-only and unable to approve pull requests, and third-party actions SHALL be pinned to a full commit SHA.

#### Scenario: Default token
- **WHEN** the repository Actions workflow permissions are queried
- **THEN** `default_workflow_permissions` is `read` and `can_approve_pull_request_reviews` is `false`

### Requirement: Changes to main are reviewed

`main` SHALL be protected so that changes require a pull request, force pushes and deletions are blocked, and workflow files are covered by CODEOWNERS.

#### Scenario: Direct push
- **WHEN** a collaborator without bypass rights pushes directly to `main`
- **THEN** the push is rejected

### Requirement: The production runner is isolated from production data

The production runner SHALL NOT run as an account that can read production secrets or other repositories' runners beyond what the deploy needs, OR SHALL be replaced by a pull-based deploy that needs no inbound runner registration.

#### Scenario: Runner identity
- **WHEN** the runner process owner is inspected on the host
- **THEN** it is a dedicated account distinct from other runners and from the account holding production secrets, or no repository runner is registered

### Requirement: Deploys are not interrupted by hardening

Each hardening step SHALL be verified with a deploy that succeeds before the step is considered done.

#### Scenario: Post-change deploy
- **WHEN** a hardening change to the workflow or runner is merged to `main`
- **THEN** the resulting deploy run completes successfully and the production services are healthy
