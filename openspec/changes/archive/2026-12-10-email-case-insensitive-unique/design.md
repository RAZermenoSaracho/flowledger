## Decisions

- Functional unique index rather than `citext`: no extension, no column type change, and the existing `@unique` stays in `schema.prisma` with a `///` pointer to the index.
- Prisma does not model expression indexes. Checked on a scratch database after `migrate deploy`: `prisma migrate diff --from-url <db> --to-schema-datamodel schema.prisma --script` prints "This is an empty migration", so the index is not reported as drift and is not dropped.
- No backfill: existing rows are already lowercase, so the migration is index-only and fails loudly if a duplicate ever existed.
- Existing `mode: "insensitive"` lookups stay as defense in depth.
- Google profile emails are normalized with `emailSchema` right after the identity is verified, so sign-up and link store the canonical form; a unique violation that is not a username conflict re-runs the find-or-create once (a concurrent callback for the same identity then resolves to the existing user) and only a second failure becomes the 409.
- Read-only checks found no row with `email <> lower(btrim(email))` in staging or production, so no data migration is added.
