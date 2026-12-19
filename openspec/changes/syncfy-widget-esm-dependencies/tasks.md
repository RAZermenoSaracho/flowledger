## 1. Widget loading
- [x] 1.1 Import the widget's ESM entry in `syncfyWidget.ts`, drop the UMD type declaration, update the loader test, add the `nodeJoseEmptyCrypto` Vite plugin and its test
- [x] 1.2 Built-output and headless-browser check under the enforced CSP (mounts, no console or CSP errors, no missing styles or Node globals)

## 2. Dependencies
- [x] 2.1 Overrides for `@grpc/grpc-js` and `uuid`; `packages/cypress-stub` stands in for the optional `cypress` dependency; targeted vue-i18n and `@intlify/*` lockfile update
- [x] 2.2 Clean `npm ci` and fresh `npm install` leave the cypress tree out; `npm ls` has no invalid or missing packages; `npm audit` before and after

## 3. Verification
- [x] 3.1 Update `docs/integrations/syncfy.md`; typecheck, lint, web tests, docs:check, `openspec validate --all --strict`
