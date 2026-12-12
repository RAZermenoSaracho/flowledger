## Why

The saved theme is applied by React after the bundle loads, so users with the dark theme see the light page flash first.

## What Changes

- A small synchronous `public/theme-init.js`, loaded from `index.html` `<head>`, applies the stored theme (`flowledger.theme`: light, dark or system via `prefers-color-scheme`) as the `dark` class and `color-scheme` on `<html>` before first paint. Same-origin script, so the CSP `script-src 'self'` is unchanged. The service worker does not cache, so no precache change.
- No API or data change.

## Capabilities

### Modified Capabilities
- `dark-theme`: adds a no-flash-on-load requirement.

## Impact

`apps/web/index.html`, `apps/web/public/theme-init.js`, a test under `apps/web/src/tests/`. Odoo #160.
