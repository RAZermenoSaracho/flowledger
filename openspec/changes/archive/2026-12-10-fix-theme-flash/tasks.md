## 1. Theme init

- [x] 1.1 Add `public/theme-init.js` and load it in `index.html` head. Verify: `npx vitest run src/tests/themeInit.test.ts` in apps/web.
- [x] 1.2 Test the script against stored dark, light, system, missing and invalid values with a `matchMedia` mock. Verified by the same run.
