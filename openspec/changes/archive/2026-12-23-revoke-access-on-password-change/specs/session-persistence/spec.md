## ADDED Requirements

### Requirement: Password change can revoke API keys and connected apps

A password change SHALL offer, unchecked by default, to revoke all of the user's API keys and OAuth grants, showing how many of each are active. When chosen, the revocation SHALL be atomic with the password update and the confirmation SHALL say that API keys and connected apps were revoked. When not chosen, keys and grants SHALL keep working. Other users' credentials SHALL never be affected, and a failed attempt SHALL revoke nothing.

#### Scenario: Revocation chosen
- **WHEN** a user changes their password with revocation chosen
- **THEN** their API keys return 401, their connected apps can neither call nor refresh, and both lists are empty of active entries

#### Scenario: Revocation not chosen
- **WHEN** a user changes their password without choosing revocation
- **THEN** their API keys and connected apps keep working

#### Scenario: Wrong current password
- **WHEN** the current password is incorrect and revocation is chosen
- **THEN** the request returns 400 and nothing is revoked
