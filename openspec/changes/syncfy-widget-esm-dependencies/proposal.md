## Why

The Syncfy widget was loaded from its pre-bundled UMD file, which embeds its own copies of vue-i18n, node-jose and uuid. Those copies are invisible to `npm audit` and to lockfile updates, so a vulnerable vue-i18n 11.1.11 and uuid shipped to browsers regardless of what the lockfile said. Odoo #224.

## What Changes

- The widget is imported through the package's ESM entry, so Vite bundles it with the lockfile's versions of its third-party libraries.
- Overrides raise `@grpc/grpc-js` and `uuid`; the widget's unused optional `cypress` dependency (and its vulnerable tree) is replaced by an empty workspace package named `cypress`.
- node-jose needs a `crypto` module with no exports under Vite, provided by a small Vite plugin (`nodeJoseEmptyCrypto`), because Rollup's CommonJS interop otherwise hands it a non-empty stub and it fails on `getHashes`.
- vue-i18n and `@intlify/*` are updated in the lockfile.

## Capabilities

### Modified Capabilities
- `reproducible-installs`: third-party code shipped with the Syncfy widget comes from lockfile-controlled versions.

## Impact

`apps/web/src/pages/Accounts/utils/syncfyWidget.ts` and its test, `apps/web/src/types/syncfy.types.ts` (removed), root `package.json` overrides, `packages/cypress-stub`, `apps/web/vite.config.ts`, `apps/web/src/utils/nodeJoseEmptyCrypto.ts`, `package-lock.json`, `docs/integrations/syncfy.md`.
