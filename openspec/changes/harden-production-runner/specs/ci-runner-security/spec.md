# ci-runner-security Specification

## Purpose
Keeps untrusted code (fork pull requests, third-party changes, stolen tokens) from executing on the production host, and defines how the host deploys only an authenticated, owner-approved revision.

## ADDED Requirements

### Requirement: External contributors cannot run workflows without owner approval

Every repository with a runner on the production host SHALL require owner approval before any workflow run from an external contributor's pull request starts, regardless of prior contributions.

#### Scenario: Returning external contributor
- **WHEN** an external contributor with a previously merged pull request opens a new pull request from a fork
- **THEN** no workflow run starts until the owner approves it

#### Scenario: Setting verified through the API
- **WHEN** `gh api repos/<owner>/<repo>/actions/permissions/fork-pr-contributor-approval` is queried
- **THEN** `approval_policy` is `all_external_contributors`

### Requirement: Untrusted events never target the production host

No workflow SHALL use `pull_request_target`, and no workflow other than the deploy workflow SHALL use a `self-hosted` runner. A policy check in GitHub-hosted PR CI SHALL fail when either rule is broken.

#### Scenario: Pull request adds a self-hosted job
- **WHEN** a pull request adds or edits a workflow, other than the deploy workflow, that uses `self-hosted`
- **THEN** the workflow policy check fails

#### Scenario: Deploy guarded against other refs and repositories
- **WHEN** the deploy workflow starts for an event other than `push`, a ref other than `main`, or a repository other than the canonical one
- **THEN** the deploy job is skipped

### Requirement: Workflows use least-privilege tokens

Every workflow SHALL declare explicit `permissions`, and the repository default workflow token SHALL be read-only and unable to approve pull requests.

#### Scenario: Default token
- **WHEN** the repository Actions workflow permissions are queried
- **THEN** `default_workflow_permissions` is `read` and `can_approve_pull_request_reviews` is `false`

### Requirement: Changes to main go through pull requests

`main` SHALL be protected by a ruleset that requires a pull request, blocks force pushes and deletions, and has no bypass actors. It SHALL NOT require an approving review while the repository has a single maintainer.

#### Scenario: Direct push
- **WHEN** anyone, including an administrator, pushes directly to `main`
- **THEN** the push is rejected

### Requirement: The host deploys only an authenticated, approved revision

The production host SHALL deploy a revision only when all of these hold: it is the target of a `prod-*` tag whose signature verifies against an allowed-signers file held on the host outside any checkout; the commit is reachable from `origin/main`; it descends from the currently deployed commit; the tag was never recorded with a different target; and every GitHub-hosted check run on that commit completed successfully. It SHALL check out exactly that commit before deploying.

#### Scenario: Valid signed tag
- **WHEN** a new `prod-*` tag signed by an allowed key points to a commit on `main` that descends from the deployed commit and has successful checks
- **THEN** the host deploys exactly that commit and records the tag, SHA and result

#### Scenario: Unsigned or untrusted tag
- **WHEN** a `prod-*` tag is unsigned or signed by a key not in the host allowed-signers file
- **THEN** nothing is deployed and the rejection is logged

#### Scenario: Commit not on main
- **WHEN** a signed tag points to a commit not reachable from `origin/main`
- **THEN** nothing is deployed

#### Scenario: Replay or moved tag
- **WHEN** an already-deployed tag is seen again, or a recorded tag now points to a different commit
- **THEN** nothing is deployed, and a moved tag is reported

#### Scenario: Silent rollback attempt
- **WHEN** a signed tag points to an ancestor of, or a commit diverging from, the deployed commit
- **THEN** nothing is deployed; rollback happens only through an explicit local command on the host

#### Scenario: Checks not green
- **WHEN** any GitHub-hosted check run on the commit is missing, pending or failed
- **THEN** nothing is deployed in that cycle

#### Scenario: Overlapping cycles
- **WHEN** a deploy cycle starts while another is running
- **THEN** the new cycle exits without acting

### Requirement: The pull-based deploy needs no inbound access or new credentials

The pull-based deploy SHALL use only outbound, anonymous access to the public repository and its public check-runs API, SHALL open no port, and SHALL run as a launchd interval job rather than a resident service.

#### Scenario: No listener
- **WHEN** the deploy job is installed
- **THEN** no new listening port exists and no GitHub token is stored for it

### Requirement: Deploys are not interrupted by hardening

Each hardening or migration step SHALL keep a working deploy path, verified by a successful deploy before the next step, and the existing runner SHALL remain registered until a pull-based deploy has succeeded.

#### Scenario: Post-change deploy
- **WHEN** a hardening change to the workflow or the deploy mechanism reaches production
- **THEN** the next deploy completes successfully and the production health checks pass
