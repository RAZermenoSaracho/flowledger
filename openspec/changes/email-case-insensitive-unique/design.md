## Decisions

- Functional unique index rather than `citext`: no extension, no column type change, and the existing `@unique` stays in `schema.prisma` with a `///` pointer to the index.
- Prisma does not model expression indexes, so `prisma migrate dev` and `migrate diff` may report the index as drift. Verified result is recorded in tasks.md. Production uses `migrate deploy`, which never diffs.
- No backfill: existing rows are already lowercase, so the migration is index-only and fails loudly if a duplicate ever existed.
- Existing `mode: "insensitive"` lookups stay as defense in depth.
