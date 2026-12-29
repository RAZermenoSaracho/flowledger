import { expect, test, type Page } from "@playwright/test";
import { auditLayout } from "./audit";
import { API_ORIGIN, installApi, type Variant } from "./fixtures/api";
import { routeInventory } from "./routeInventory";
import { scenarios } from "./scenarios";
import { viewports } from "./viewports";

const FIXED_NOW = new Date("2026-11-15T12:00:00Z");

/** Loads `url` against the fixture API, waits for the app to settle, and fails on crashes, unmatched API calls and layout violations. */
async function audit(page: Page, opts: { url: string; auth: boolean; variant: Variant; open?: (page: Page) => Promise<void> }) {
  const crashes: string[] = [];
  page.on("pageerror", (error) => crashes.push(error.message));
  await page.clock.setFixedTime(FIXED_NOW);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const unmatched = await installApi(page, { variant: opts.variant, authed: opts.auth });
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}";
      document.head.append(style);
    });
  });
  await page.goto(opts.url);
  if (opts.variant !== "loading") await page.waitForLoadState("networkidle");
  await page.waitForTimeout(400);
  await opts.open?.(page);
  await page.waitForTimeout(200);

  const violations = await auditLayout(page);
  const viewport = page.viewportSize();
  const problems = [
    ...crashes.map((message) => `PAGE ERROR: ${message}`),
    ...unmatched.map((request) => `UNMATCHED API REQUEST (add a fixture): ${request}`),
    ...violations.map((v) => `${v.kind.toUpperCase()}: ${v.element}\n      ${v.detail}`)
  ];
  expect(problems, `route=${opts.url} variant=${opts.variant} viewport=${viewport?.width}x${viewport?.height}\n  ${problems.join("\n  ")}`).toEqual([]);
}

test("Enter in the password field signs in with exactly one request", async ({ page }) => {
  await installApi(page, { variant: "populated", authed: false });
  let requests = 0;
  await page.route(`${API_ORIGIN}/auth/login`, (route) => {
    if (route.request().method() === "POST") requests += 1;
    return route.fulfill({
      status: 400,
      headers: { "access-control-allow-origin": new URL(page.url()).origin, "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type" },
      json: { message: "Invalid credentials" }
    });
  });
  await page.goto("/login");
  await page.getByLabel("Email").fill("jane@example.com");
  await page.getByLabel("Password").pressSequentially("password123");
  await page.keyboard.press("Enter");

  await expect(page.getByText("Invalid credentials")).toBeVisible();
  expect(requests).toBe(1);
});

for (const viewport of viewports) {
  test.describe(`viewport ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const entry of routeInventory) {
      for (const { url, variants = ["populated" as Variant] } of entry.urls) {
        for (const variant of variants) {
          test(`${url} [${variant}] @${viewport.name}`, async ({ page }) => {
            await audit(page, { url, auth: entry.auth, variant });
          });
        }
      }
    }

    for (const scenario of scenarios) {
      test(`scenario: ${scenario.name} @${viewport.name}`, async ({ page }) => {
        await audit(page, { url: scenario.url, auth: true, variant: scenario.variant ?? "populated", open: scenario.open });
      });
    }
  });
}
