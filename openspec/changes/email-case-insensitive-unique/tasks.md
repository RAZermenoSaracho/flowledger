## 1. Implementation

- [ ] 1.1 Add `emailSchema` and use it in register, login, profile and email-change schemas; schema tests cover mixed case and whitespace.
- [ ] 1.2 Add the migration and the `///` comment in `schema.prisma`; record the `prisma migrate diff` drift result in this file.
- [ ] 1.3 Map P2002 to 409 in `registerUser` and Google account creation; confirm `updateEmail`; unit tests.
- [ ] 1.4 Integration test: concurrent case-variant register (one 201, one 409), login in any casing, email change to a case variant (409), direct `prisma.user.create` of a case variant fails.

## 2. Docs and verification

- [ ] 2.1 Update `docs/domains/identity/authentication.md` and `docs/architecture/data-model.md`.
- [ ] 2.2 `npm run typecheck`, `npm run lint`, touched tests, `npm run docs:check`, `openspec validate --all --strict`.
