## MODIFIED Requirements

### Requirement: Refresh cookie is limited to the API host

The refresh-token cookie SHALL be host-only on the API host, and on HTTPS deployments SHALL carry the `__Host-` prefix so that no other subdomain can set it. The presence cookie SHALL keep its configured domain, and SHALL stay free of credentials. Browsers holding an older refresh cookie, unprefixed or domain-scoped, SHALL have it cleared without being signed out.

#### Scenario: New or rotated session
- **WHEN** the API sets a refresh cookie on an HTTPS deployment
- **THEN** it has the `__Host-` name, `Path=/`, `Secure`, `HttpOnly`, `SameSite=Strict` and no `Domain`

#### Scenario: Plain-HTTP development
- **WHEN** the API sets a refresh cookie over HTTP
- **THEN** it keeps the unprefixed name and `Path=/auth`

#### Scenario: Browser with the older cookie
- **WHEN** a browser holding only the older cookie refreshes during the transition
- **THEN** the session continues, the new cookie is set and the older ones are expired

#### Scenario: Planted unprefixed cookie
- **WHEN** a request carries both the `__Host-` cookie and an unprefixed one
- **THEN** only the `__Host-` cookie is used

#### Scenario: Logout
- **WHEN** a user logs out
- **THEN** the token is revoked and both cookie names are cleared
