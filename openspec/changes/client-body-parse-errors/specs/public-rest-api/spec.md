## MODIFIED Requirements

### Requirement: Error shape
Errors SHALL use the existing JSON shape `{ "message": string, ...details }` with status 400, 401, 403, 404, 413, 415, 429 or 500. A malformed JSON body SHALL return 400, a body over the size limit 413, and an unsupported content encoding or charset 415, none of them logged as unhandled errors. Error bodies SHALL NOT contain credential material.

#### Scenario: Unauthorized body
- **WHEN** authentication fails
- **THEN** the body is JSON with a `message` and never echoes the presented token

#### Scenario: Malformed JSON
- **WHEN** a request sends `{bad` with `Content-Type: application/json`
- **THEN** the response is 400 with `message` `Invalid request body`

#### Scenario: Oversized body
- **WHEN** a request body exceeds the parser limit
- **THEN** the response is 413
