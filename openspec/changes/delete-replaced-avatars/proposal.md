## Why

Replacing an avatar leaves the previous file publicly reachable under `/uploads/avatars/`, with any EXIF metadata such as location (Odoo #166).

## What Changes

- `uploadAvatar` deletes the user's previous local avatar file after the database update succeeds, through `users/utils/avatarFile.ts`. Only the user's own local files are eligible, and a failed delete is logged by error code and never fails the request.
- No avatar-remove path exists, so none is touched. Metadata stripping is out of scope (no image library); the EXIF limitation is documented.

## Capabilities

### Modified Capabilities
- `profile-identity-layout`: avatar replacement removes the previous file.

## Impact

- Code: `apps/api/src/modules/users/services/update.service.ts`, `apps/api/src/modules/users/utils/avatarFile.ts` (+ tests).
- Docs: `docs/domains/identity/authentication.md`, `docs/architecture/data-model.md`. No schema, API contract or dependency changes.
