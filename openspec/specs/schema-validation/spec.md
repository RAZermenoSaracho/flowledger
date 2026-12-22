# schema-validation Specification

## Purpose
Defines how shared request schemas validate input on every surface (web, REST, `/v1` and MCP): partial updates add no defaults, and oversized collections fail fast.

## Requirements

### Requirement: Update schemas apply no defaults
A schema validating a partial update (REST `PATCH`/`PUT` body or MCP `update_*` tool input) SHALL NOT add any field the caller omitted. Create schemas MAY apply defaults.

#### Scenario: Empty account update
- **WHEN** `PUT /accounts/:id` is sent with `{}` or `{ "name": "x" }`
- **THEN** the parsed body contains only the fields sent, and the account's currency and initial balance are unchanged

#### Scenario: Create keeps defaults
- **WHEN** an account is created without `currency`
- **THEN** the currency defaults to `USD`

### Requirement: Oversized collections fail fast
The validation library SHALL be a version without GHSA-mrhx-c7xc-m3w5, with a single installed copy, and an array exceeding its `max` or `length` constraint SHALL fail with one issue without validating each element.

#### Scenario: Oversized array
- **WHEN** a 1,000,000-element array is validated against `array(...).max(10)`
- **THEN** one `too_big` issue is returned and memory use stays bounded

#### Scenario: Audit
- **WHEN** `npm audit` runs on the lockfile
- **THEN** it reports no zod advisory
