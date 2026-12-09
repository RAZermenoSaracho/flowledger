## MODIFIED Requirements

### Requirement: Authorization request validation
`/authorize` SHALL require `response_type=code`, a `redirect_uri` that exactly matches one of the document's `redirect_uris` (an http loopback entry on `localhost`, `127.0.0.1` or `[::1]` matches any port with the same scheme, host and path), a PKCE `code_challenge` with method `S256` (`plain` is rejected), and `resource` equal to `${PUBLIC_API_URL}/mcp`. An invalid client or redirect SHALL produce an error page and never a redirect to the supplied redirect URI. Other errors SHALL redirect to the validated redirect URI with `error`, the client's `state` and the issuer as `iss` (RFC 9207).

#### Scenario: Redirect URI not registered
- **WHEN** `redirect_uri` is not in the client's document
- **THEN** the user sees an error and is not redirected

#### Scenario: Missing or wrong resource
- **WHEN** `resource` is absent or differs from `${PUBLIC_API_URL}/mcp`
- **THEN** the client is redirected with `error=invalid_target`, `state` and `iss`

#### Scenario: Plain PKCE
- **WHEN** `code_challenge_method=plain` or no challenge is sent
- **THEN** the request is rejected with `invalid_request`

#### Scenario: Loopback port
- **WHEN** the document lists `http://localhost/callback` and the request uses `http://localhost:53124/callback`
- **THEN** the redirect is accepted and the code is later delivered to exactly the requested URI

## ADDED Requirements

### Requirement: Abandoned grant cleanup
Every hour the API SHALL delete OAuth grants where `codeUsedAt IS NULL`, `accessTokenHash IS NULL` and `codeExpiresAt` is more than one hour in the past. Grants whose code was exchanged, grants holding an access token and grants whose code expired less than one hour ago SHALL be preserved.

#### Scenario: Abandoned grant removed
- **WHEN** a grant's code was never exchanged and expired two hours ago
- **THEN** the hourly cleanup deletes it

#### Scenario: Exchanged or recent grants kept
- **WHEN** a grant has `codeUsedAt`, has an `accessTokenHash`, or its code expired 30 minutes ago
- **THEN** the cleanup leaves it untouched
