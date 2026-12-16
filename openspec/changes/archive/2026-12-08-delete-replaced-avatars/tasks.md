## 1. Cleanup

- [x] 1.1 Add `deletePreviousAvatar` in `users/utils/avatarFile.ts` with its test. Verify: `npx vitest run src/modules/users/utils/tests/avatarFile.test.ts`.
- [x] 1.2 Call it from `uploadAvatar` after the update, with service tests for replace, external URL, traversal, other user's file, shared reference and unlink failure. Verify: `npx vitest run src/modules/users/services/tests/update.service.test.ts`.

## 2. Docs and verification

- [x] 2.1 Document cleanup and the EXIF limitation in the identity and data-model docs.
- [x] 2.2 `npm run typecheck`, `npm run lint`, `npm run docs:check`, `openspec validate --all --strict`.
