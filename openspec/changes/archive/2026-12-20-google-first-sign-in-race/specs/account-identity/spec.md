## MODIFIED Requirements

### Requirement: Google sign-in never links by email alone

Google sign-in SHALL enter an account only through an existing link to that Google identity, or by creating a new account when no account has the email. If an unlinked account already has the email, in any letter case, sign-in SHALL be refused without creating a link or a session.

#### Scenario: Returning linked user
- **WHEN** a Google identity already linked to an account signs in
- **THEN** the user enters that account, even if the account's email has since changed

#### Scenario: New user
- **WHEN** a verified Google identity signs in and no account has its email
- **THEN** a new account and link are created and the user is signed in

#### Scenario: Email matches an unlinked account
- **WHEN** a Google identity signs in and an unlinked account has the same email
- **THEN** no link or session is created, and the login page says to sign in with the existing method and connect Google from Profile

#### Scenario: Concurrent first sign-ins
- **WHEN** two first sign-ins for one Google identity run at the same time
- **THEN** both receive a session and exactly one account is created

#### Scenario: Existing links keep working
- **WHEN** an account linked before this requirement signs in with Google
- **THEN** sign-in continues to work
