import { expect, test, type Page } from "@playwright/test";
import { auditLayout } from "./audit";
import { API_ORIGIN, installApi, type Variant } from "./fixtures/api";
import { TRANSACTIONS } from "./fixtures/data";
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

/** The populated transaction list over an API whose deletes really remove the record. */
async function openDeletableTransactions(page: Page) {
  await installApi(page, { variant: "populated", authed: true });
  let transactions = TRANSACTIONS;
  await page.route(`${API_ORIGIN}/transactions**`, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = { "access-control-allow-origin": new URL(page.url()).origin, "access-control-allow-credentials": "true" };
    if (request.method() === "DELETE") {
      transactions = transactions.filter((transaction) => !pathname.endsWith(`/${transaction.id}`));
      return route.fulfill({ headers, json: {} });
    }
    if (request.method() !== "GET" || pathname !== "/transactions") return route.fallback();
    return route.fulfill({ headers, json: { data: transactions, meta: { total: transactions.length, limit: 80, offset: 0 } } });
  });
  await page.goto("/transactions");
  const rows = page.locator("[data-list-row]");
  await expect(rows).toHaveCount(TRANSACTIONS.length);
  const ids = await rows.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-list-row")));
  return { rows, ids, row: (index: number) => page.locator(`[data-list-row="${ids[index]}"]`) };
}

// Needs a real browser: a modal dialog makes the page inert and a disabled button drops focus, neither of which jsdom does.
test("keyboard focus stays in the list after a card is deleted", async ({ page }) => {
  const { rows, ids, row } = await openDeletableTransactions(page);
  const askToDelete = async (index: number) => {
    await row(index).getByRole("button", { name: /^Actions for/ }).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Delete transaction" })).toBeFocused();
  };

  await askToDelete(1);
  await page.keyboard.press("Escape");
  await expect(row(1).getByRole("button", { name: /^Actions for/ })).toBeFocused();

  await askToDelete(1);
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(ids.length - 1);
  await expect(row(2).locator(":focus")).toHaveCount(1);

  await askToDelete(ids.length - 1);
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(ids.length - 2);
  await expect(row(ids.length - 2).locator(":focus")).toHaveCount(1);
});

// The two ways a person lost their place while the keyboard-only test above passed: confirming with the mouse, and
// deleting from the record page, after which Tab landed on the list's tab selector.
test("the next card has a visible focus after a delete by mouse or from the record page", async ({ page }) => {
  const { rows, ids, row } = await openDeletableTransactions(page);
  const expectPlaceAt = async (index: number) => {
    const link = row(index).getByRole("link");
    await expect(link).toBeFocused();
    // The ring a person sees, whether or not this browser counts script focus as `:focus-visible`.
    await expect.poll(() => link.evaluate((element) => getComputedStyle(element, "::after").boxShadow)).toContain("0px 0px 0px 2px");
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expect.poll(() => link.evaluate((element) => getComputedStyle(element, "::after").boxShadow)).toContain("rgb(52, 211, 153)");
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    await page.keyboard.press("Tab");
    await expect(row(index).getByRole("button", { name: /^Actions for/ })).toBeFocused();
  };

  await row(1).getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete transaction" }).click();
  await expect(rows).toHaveCount(ids.length - 1);
  await expectPlaceAt(2);

  await row(2).getByRole("link").click();
  await page.getByRole("button", { name: "Record actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete transaction" }).click();
  await expect(rows).toHaveCount(ids.length - 2);
  await expectPlaceAt(3);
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
