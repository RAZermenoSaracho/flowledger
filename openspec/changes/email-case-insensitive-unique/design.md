## Decisions

- Functional unique index rather than `citext`: no extension, no column type change, and the existing `@unique` stays in `schema.prisma` with a `///` pointer to the index.
- Prisma does not model expression indexes. Checked on a scratch database after `migrate deploy`: `prisma migrate diff --from-url <db> --to-schema-datamodel schema.prisma --script` prints "This is an empty migration", so the index is not reported as drift and is not dropped.
- No backfill: existing rows are already lowercase, so the migration is index-only and fails loudly if a duplicate ever existed.
- Existing `mode: "insensitive"` lookups stay as defense in depth.
