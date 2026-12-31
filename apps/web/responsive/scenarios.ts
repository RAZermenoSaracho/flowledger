import { expect, type Locator, type Page } from "@playwright/test";
import type { Variant } from "./fixtures/api";

/** A page state reached by interacting after load (dialogs, expanded forms, menus), audited like a route. */
export type Scenario = { name: string; url: string; variant?: Variant; open: (page: Page) => Promise<void> };

/** Opens a delete dialog through `openMenu`, checks its buttons can be reached and, when `refuse`, has the server refuse. */
const deleteDialog = (openMenu: (page: Page) => Promise<void>, refuse: boolean) => async (page: Page) => {
  await openMenu(page);
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog", { name: /^Delete (group|category)\?$/ });
  const remove = dialog.getByRole("button", { name: /^Delete (group|category)$/ });
  await expect(remove).toBeDisabled();
  if (refuse) {
    await dialog.getByRole("textbox").fill(await dialog.locator("label span").innerText());
    await remove.click();
    await dialog.getByRole("alert").waitFor();
    await expect(remove).toHaveCount(0);
  }
  for (const button of await dialog.getByRole("button").all()) {
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
  }
};

const deleteDialogScenarios: Scenario[] = [
  { name: "group list card", url: "/groups", menu: (page: Page) => page.getByRole("button", { name: /^Actions for Trip/ }).click() },
  { name: "group view", url: "/groups/grp-1", menu: (page: Page) => page.getByRole("button", { name: "Record actions" }).click() },
  { name: "personal category", url: "/categories", menu: (page: Page) => page.getByRole("button", { name: /^Actions for Food/ }).click() },
  {
    name: "group category",
    url: "/groups/grp-1",
    menu: async (page: Page) => {
      await page.getByRole("tab", { name: "Categories" }).click();
      await page.getByRole("button", { name: /^Actions for Food/ }).click();
    }
  }
].flatMap(({ name, url, menu }) =>
  [false, true].map((refuse) => ({
    name: `${name}: delete dialog${refuse ? " refused by the server" : ""}`,
    url,
    open: deleteDialog(menu, refuse)
  }))
);

const openMenuItem = (label: RegExp) => async (page: Page) => {
  await page.locator("[aria-haspopup=menu]:visible").first().click();
  await page.getByRole("menuitem", { name: label }).first().click();
};

/** Adds up to 8 long filters, checking at 0, 1, 3 and 8 that the bar keeps its height, then removes the last chip. */
async function expectSingleRowSearchBar(page: Page) {
  const input = page.getByRole("searchbox", { name: "Search transactions" });
  const track = page.getByTestId("scroll-x-search-chips");
  const bar = track.locator("xpath=..");
  const menu = page.getByRole("button", { name: "Filter, group, and sort" });
  const removes = page.getByRole("button", { name: /^Remove .* filter$/ });
  const expectFixedControls = async () => {
    expect((await bar.boundingBox())!.height).toBe(40);
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(bar.locator(":scope > svg")).toBeInViewport({ ratio: 1 });
  };

  await input.waitFor();
  while (await removes.count()) await removes.first().click();
  await expectFixedControls();

  for (let count = 1; count <= 8; count++) {
    await input.fill(`Quarterly insurance premium for the family car ${count}`);
    await input.press("Enter");
    await expect(removes).toHaveCount(count);
    if (count === 1 || count === 3 || count === 8) {
      await expectFixedControls();
      await expect(input).toBeInViewport();
    }
  }

  expect(await track.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

  // Removing a chip from the middle of the row leaves the row where the user scrolled it.
  await removes.nth(3).evaluate((el) => el.scrollIntoView({ block: "nearest", inline: "center" }));
  const scrolled = await track.evaluate((el) => el.scrollLeft);
  await removes.nth(3).click();
  await expect(removes).toHaveCount(7);
  expect(await track.evaluate((el) => el.scrollLeft)).toBe(scrolled);
  await removes.first().focus();
  await expect(removes.first()).toBeInViewport({ ratio: 1 });
  if (page.viewportSize()!.width < 640) {
    const chip = (await removes.first().locator("xpath=..").boundingBox())!;
    expect(chip.width).toBeLessThan((await track.boundingBox())!.width);
    const target = (await removes.first().boundingBox())!;
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(24);
  }

  await removes.last().scrollIntoViewIfNeeded();
  await removes.last().click();
  await expect(removes).toHaveCount(6);
  await expect(page.getByRole("button", { name: /car 8 filter$/ })).toHaveCount(0);
  await expectFixedControls();
}

/** Adds long filters to the search bar of a related-transactions tab; the bar must not widen its column. */
async function expectChipsContained(page: Page) {
  const input = page.getByRole("searchbox", { name: "Search transactions" });
  for (let count = 1; count <= 4; count++) {
    await input.fill(`Quarterly insurance premium for the family car ${count}`);
    await input.press("Enter");
  }
  await expect(page.getByRole("button", { name: "Filter, group, and sort" })).toBeInViewport({ ratio: 1 });
}

/**
 * Puts the last card's menu trigger just above the bottom bar (or the bottom edge), opens it, and checks that the menu
 * flipped above the trigger with its first and last items clickable, so neither the header nor the bar covers them.
 */
const openLastCardMenu = (path: RegExp) => async (page: Page) => {
  const trigger = page.getByRole("button", { name: /^Actions for / }).last();
  await trigger.waitFor();
  const bar = page.locator("[data-viewport-inset=bottom]");
  const barHeight = (await bar.isVisible()) ? (await bar.boundingBox())!.height : 0;
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = (await trigger.boundingBox())!;
  await page.setViewportSize({ width: page.viewportSize()!.width, height: Math.ceil(box.y + box.height + barHeight + 4) });
  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeInViewport({ ratio: 1 });
  const menuBox = (await menu.boundingBox())!;
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual((await trigger.boundingBox())!.y);
  await menu.getByRole("menuitem").first().click({ trial: true });
  await menu.getByRole("menuitem").last().click({ trial: true });
  await expect(page).toHaveURL(path);
};

/** Hovers the bottom-left corner of the first card holding `target` and checks the card's background, i.e. whether it looks clickable. */
const hoverCard = async (page: Page, target: Locator, highlighted: boolean) => {
  const card = target.first().locator("xpath=ancestor::div[contains(concat(' ', @class, ' '), ' relative ')][1]");
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  await card.hover({ position: { x: 4, y: box.height - 4 } });
  // The background is only final at once with transitions off (see `audit`); a mid-transition read would pass the flat check.
  await expect(card).toHaveCSS("transition-duration", "0s");
  await expect(card).toHaveCSS("background-color", highlighted ? "rgb(248, 250, 252)" : "rgba(0, 0, 0, 0)");
};

const cardHoverScenarios: Scenario[] = [
  "/accounts",
  "/groups",
  "/transactions",
  "/categories",
  "/notification-models",
  "/debts?tab=awaiting",
  "/debts?tab=balances",
  "/debts?tab=sharedExpenses"
].map((url) => ({
  name: `card hover: whole card highlights on ${url}`,
  url,
  // The class marks the title link or button that RecordCard stretches over its card.
  open: (page) => hoverCard(page, page.locator("[class*='after:inset-0']"), true)
}));

/** Fails unless Previous, Next and the options menu trigger are the same box on the same line. */
const expectPagerMatchesMenu = async (page: Page) => {
  const [menu, ...steps] = await Promise.all(
    ["Record actions", "Previous record", "Next record"].map(async (name) => (await page.getByRole("button", { name, exact: true }).boundingBox())!)
  );
  for (const step of steps) {
    expect([step.width, step.height]).toEqual([menu!.width, menu!.height]);
    expect(step.y).toBe(menu!.y);
  }
};

/** Interactive states audited in addition to the plain routes of `routeInventory`. */
export const scenarios: Scenario[] = [
  {
    name: "categories: edit form with a monthly budget",
    url: "/categories",
    open: async (page) => {
      const card = page.locator("div.relative.rounded-md").filter({ hasText: "Food and groceries" }).first();
      await card.getByRole("progressbar").waitFor();
      await card.getByRole("button", { name: /^Food and groceries/ }).click();
      await page.getByLabel("Monthly budget (MXN)").waitFor();
    }
  },
  {
    name: "group categories: budget summary, over budget, partial and a limit in another currency",
    url: "/groups/grp-1",
    open: async (page) => {
      await page.getByRole("tab", { name: "Categories" }).click();
      await page.getByRole("progressbar", { name: "Group budget used" }).waitFor();
      await page.getByText(/is not counted until it is set again/).waitFor();
    }
  },
  {
    name: "group categories: how a budget is calculated",
    url: "/groups/grp-1",
    open: async (page) => {
      await page.getByRole("tab", { name: "Categories" }).click();
      await page.getByRole("button", { name: /^How is Food.* calculated\?$/ }).first().click();
      await page.getByText(/^Your expenses:/).click();
      await page.getByText(/^Other members' records:/).waitFor();
      await page.getByText("Unknown date").first().waitFor();
      await page.getByText(/^Settlement, not counted: 1/).click();
    }
  },
  {
    name: "account: how the balance is calculated",
    url: "/accounts/acc-invest",
    open: async (page) => {
      await page.getByRole("button", { name: /^How is the balance of .* calculated\?$/ }).click();
      await page.getByText(/^Money out:/).click();
      await page.getByText(/^Cash:/).last().waitFor();
      await page.getByText(/^SupercalifragilisticexpialidociousHoldingName:/).waitFor();
    }
  },
  {
    name: "group general: currency change warning",
    url: "/groups/grp-1",
    open: async (page) => {
      await page.getByRole("combobox", { name: "Currency" }).click();
      await page.getByRole("option", { name: /USD/ }).click();
      await page.getByRole("status").filter({ hasText: "will not count" }).waitFor();
    }
  },
  {
    name: "group category: unsaved changes dialog over an edited card",
    url: "/groups/grp-1",
    open: async (page) => {
      await page.getByRole("tab", { name: "Categories" }).click();
      await page.getByRole("button", { name: /^Food/ }).first().click();
      await page.getByLabel("Name", { exact: true }).fill("Edited");
      await page.getByRole("link", { name: "Back to groups" }).click();
      await page.getByRole("dialog", { name: "Discard unsaved changes?" }).waitFor();
    }
  },
  {
    name: "transactions: opened from a filter link, totals per currency",
    url: `/transactions?filters=${encodeURIComponent(JSON.stringify([["type", "=", "expense"], ["categoryId", "=", "not-mine-a-long-identifier-0123456789"]]))}`,
    open: async (page) => {
      await page.getByRole("region", { name: "Totals of all matching transactions" }).getByText("USD", { exact: true }).waitFor();
    }
  },
  {
    name: "credit card: statement amount editor open",
    url: "/accounts/acc-card?tab=credit-card",
    open: async (page) => {
      await page.getByRole("button", { name: /^Edit bank amount for period/ }).first().click();
      await page.getByRole("textbox", { name: /^Bank amount to avoid interest/ }).waitFor();
    }
  },
  {
    name: "transaction opened from the list: record header with pager",
    url: "/transactions",
    open: async (page) => {
      await page.locator("a[href='/transactions/tx-long']").click();
      await page.getByRole("button", { name: "Next record" }).waitFor();
    }
  },
  {
    name: "shared transaction: delete dialog with a long list of consequences",
    url: "/transactions/tx-long",
    open: async (page) => {
      await page.getByRole("button", { name: "Record actions" }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      const dialog = page.getByRole("dialog", { name: "Delete transaction?" });
      await dialog.getByRole("button", { name: "Delete transaction" }).click();
      await dialog.getByRole("button", { name: "Only remove my record" }).waitFor();
      for (const button of await dialog.getByRole("button").all()) {
        await button.scrollIntoViewIfNeeded();
        await expect(button).toBeInViewport({ ratio: 1 });
      }
    }
  },
  {
    name: "transaction opened from the list: dirty record header with pager",
    url: "/transactions",
    open: async (page) => {
      await page.locator("a[href='/transactions/tx-long']").click();
      await page.getByRole("button", { name: "Next record" }).waitFor();
      await expectPagerMatchesMenu(page);
      await page.getByLabel("Name", { exact: true }).fill("Edited");
      await page.getByRole("button", { name: "Save" }).waitFor();
      await expectPagerMatchesMenu(page);
    }
  },
  {
    name: "transaction opened from a list of thousands: clean and dirty record header with pager",
    url: "/transactions",
    open: async (page) => {
      await page.locator("a[href='/transactions/tx-long']").click();
      await page.getByRole("button", { name: "Next record" }).waitFor();
      // The fixtures are short, so give the history entry a four-digit total.
      await page.evaluate(() => {
        const state = history.state as { usr: { pager: { total: number } } };
        state.usr.pager.total = 5000;
        history.replaceState(state, "");
      });
      await page.reload();
      await page.getByText("of 5000").waitFor();
      await expectPagerMatchesMenu(page);
      await page.getByLabel("Name", { exact: true }).fill("Edited");
      await page.getByRole("button", { name: "Save" }).waitFor();
      await expectPagerMatchesMenu(page);
    }
  },
  ...[
    { record: "account", list: "/accounts", href: "/accounts/acc-checking" },
    { record: "group", list: "/groups", href: "/groups/grp-1" }
  ].map(({ record, list, href }) => ({
    name: `${record} opened from the list: dirty record header with pager and menu`,
    url: list,
    open: async (page: Page) => {
      await page.locator(`a[href='${href}']`).click();
      await page.getByRole("button", { name: "Next record" }).waitFor();
      await expectPagerMatchesMenu(page);
      await page.getByLabel("Name", { exact: true }).fill("Edited");
      await expectPagerMatchesMenu(page);
      for (const name of ["Previous record", "Next record", "Save", "Cancel", "Record actions"]) {
        await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
      }
    }
  })),
  {
    name: "debts settled history: request reversal dialog",
    url: "/debts?tab=settled",
    open: async (page) => {
      await page.getByRole("button", { name: /^Request reversal of settlement/ }).first().click();
      await page.getByRole("dialog").waitFor();
    }
  },
  {
    name: "settlement requests: withdraw confirmation",
    url: "/debts?tab=settlementRequests&settlementSub=byMe",
    open: async (page) => {
      await page.getByRole("button", { name: /^Withdraw request for/ }).first().click();
      await page.getByRole("dialog").waitFor();
    }
  },
  {
    name: "debts settled history: hide settlement confirmation",
    url: "/debts?tab=settled",
    open: async (page) => {
      await page.getByRole("button", { name: /^Hide settlement/ }).first().click();
      await page.getByRole("dialog").waitFor();
    }
  },
  {
    name: "reversal requests: awaiting my approval with consent ticked",
    url: "/debts?tab=reversalRequests&reversalSub=forMe",
    open: async (page) => {
      const checkbox = page.getByRole("checkbox", { name: /Also remove my transaction/ }).first();
      await checkbox.check();
      await expect(checkbox).toBeChecked();
    }
  },
  {
    name: "reversal requests: approve shows the success banner",
    url: "/debts?tab=reversalRequests&reversalSub=forMe",
    open: async (page) => {
      await page.locator("#reversal-rev-open").getByRole("button", { name: "Approve" }).click();
      await page.getByRole("status").filter({ hasText: "Reversal approve done" }).waitFor();
    }
  },
  {
    name: "reversal requests: reject confirmation dialog",
    url: "/debts?tab=reversalRequests&reversalSub=forMe",
    open: async (page) => {
      await page.locator("#reversal-rev-open").getByRole("button", { name: "Reject" }).click();
      await page.getByRole("dialog").waitFor();
    }
  },
  {
    name: "reversal requests: reject confirmed banner",
    url: "/debts?tab=reversalRequests&reversalSub=forMe",
    open: async (page) => {
      await page.locator("#reversal-rev-open").getByRole("button", { name: "Reject" }).click();
      await page.getByRole("button", { name: "Reject reversal" }).click();
      await page.getByRole("status").filter({ hasText: "Reversal rejected" }).waitFor();
    }
  },
  {
    name: "reversal requests: cancel confirmed banner",
    url: "/debts?tab=reversalRequests&reversalSub=byMe",
    open: async (page) => {
      await page.locator("#reversal-rev-mine-long").getByRole("button", { name: "Cancel request" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Cancel request" }).click();
      await page.getByRole("status").filter({ hasText: "Reversal request cancelled" }).waitFor();
    }
  },
  {
    name: "reversal requests: banner after dismiss",
    url: "/debts?tab=reversalRequests&reversalSub=forMe",
    open: async (page) => {
      await page.locator("#reversal-rev-open").getByRole("button", { name: "Approve" }).click();
      await page.getByRole("button", { name: "Dismiss" }).click();
      await expect(page.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
    }
  },
  {
    name: "debts legacy pending URL lands on settlement requests",
    url: "/debts?tab=pending&pending=forMe",
    open: async (page) => {
      await expect(page).toHaveURL(/tab=settlementRequests&settlementSub=forMe/);
    }
  },
  {
    name: "reversal requests: already processed (409) error banner",
    url: "/debts?tab=reversalRequests&reversalSub=forMe",
    open: async (page) => {
      await page.locator("#reversal-rev-conflict").getByRole("button", { name: "Approve" }).click();
      await page.getByRole("alert").filter({ hasText: "already processed" }).waitFor();
    }
  },
  {
    name: "reversal requests: cancel confirmation dialog",
    url: "/debts?tab=reversalRequests&reversalSub=byMe",
    open: async (page) => {
      await page.locator("#reversal-rev-mine-long").getByRole("button", { name: "Cancel request" }).click();
      await page.getByRole("dialog").waitFor();
    }
  },
  {
    name: "debts settled history: reversed settlement highlighted",
    url: "/debts?tab=settled&settlementId=sr-reversed-long",
    open: async (page) => {
      await expect(page.getByText("Reversed settlements")).toBeVisible();
      await expect(page.locator("#settlement-sr-reversed-long")).toBeVisible();
    }
  },
  {
    name: "reversal requests: empty approvals list",
    url: "/debts?tab=reversalRequests&reversalSub=forMe",
    variant: "empty",
    open: async (page) => {
      await expect(page.getByText("No reversal requests to review.")).toBeVisible();
    }
  },
  {
    name: "reversal requests: empty outgoing list",
    url: "/debts?tab=reversalRequests&reversalSub=byMe",
    variant: "empty",
    open: async (page) => {
      await expect(page.getByText(/No outgoing reversal requests/)).toBeVisible();
    }
  },
  {
    name: "person debt: settlement request form expanded",
    url: "/debts/balances/user%3Auser-ana",
    open: async (page) => {
      await page.getByRole("tab", { name: /I Owe Them/ }).click();
      const summary = page.locator("summary", { hasText: "Request settlement" }).first();
      await summary.click();
      await expect(summary.locator("xpath=..")).toHaveAttribute("open", "");
    }
  },
  {
    name: "person debt: settle selected confirmation",
    url: "/debts/balances/user%3Auser-ana",
    open: async (page) => {
      await page.getByRole("tab", { name: /They Owe Me/ }).click();
      await page.locator('button:visible:has-text("Select all"), input[aria-label="Select all"]:visible').first().click();
      await page.getByRole("button", { name: "Settle Selected" }).click();
      await page.getByRole("dialog").waitFor();
    }
  },
  {
    name: "shared expense detail: delete confirmation",
    url: "/debts/shared-expenses/se-2",
    open: async (page) => {
      await openMenuItem(/Delete shared expense/)(page);
      await page.getByRole("dialog").waitFor();
    }
  },
  {
    name: "transaction detail: delete confirmation",
    url: "/transactions/tx-long",
    open: async (page) => {
      await openMenuItem(/^Delete$/)(page);
      await page.getByRole("dialog").waitFor();
    }
  },
  {
    name: "transaction detail: unsaved changes confirmation",
    url: "/transactions/tx-long",
    open: async (page) => {
      await page.getByRole("textbox", { name: "Name", exact: true }).fill("An edited name that was never saved");
      await page.getByRole("link", { name: "Back to transactions" }).click();
      await page.getByRole("dialog", { name: "Discard unsaved changes?" }).waitFor();
    }
  },
  {
    name: "debts balances: mobile/desktop action menu open",
    url: "/debts?tab=balances",
    open: async (page) => {
      await page.locator("[aria-haspopup=menu]:visible").first().click();
    }
  },
  {
    name: "categories: card actions live only in the three-dot menu",
    url: "/categories",
    open: async (page) => {
      await expect(page.getByRole("button", { name: /^(Archive|Restore|Delete)$/ })).toHaveCount(0);
      await page.getByRole("button", { name: /^Actions for / }).last().click();
      await page.getByRole("menuitem", { name: "Delete" }).waitFor();
    }
  },
  {
    name: "transactions: last row actions menu open",
    url: "/transactions",
    open: async (page) => {
      await page.getByRole("button", { name: /^Actions for / }).last().click();
      await page.getByRole("menuitem", { name: "Delete" }).waitFor();
    }
  },
  {
    name: "transactions: first row menu stays above the next card",
    url: "/transactions",
    open: async (page) => {
      await page.getByRole("button", { name: /^Actions for / }).first().click();
      await page.getByRole("menuitem", { name: "Delete" }).click({ trial: true });
      await expect(page).toHaveURL(/\/transactions$/);
    }
  },
  {
    name: "transactions: clicking the card body opens the record",
    url: "/transactions",
    open: async (page) => {
      const card = page.getByRole("button", { name: /^Actions for / }).first().locator("xpath=../..");
      const box = (await card.boundingBox())!;
      await card.click({ position: { x: 8, y: box.height - 8 } });
      await expect(page).toHaveURL(/\/transactions\/[^/]+$/);
    }
  },
  {
    name: "transactions: a very large amount leaves the title readable",
    url: "/transactions",
    open: async (page) => {
      const title = page.locator("a[href='/transactions/tx-long']");
      expect((await title.boundingBox())!.width).toBeGreaterThan(140);
      // The row's amount, and the same amount in the totals box above the list.
      for (const text of ["-MX$987,654,321.99", "Expenses MX$987,654,321.99"]) {
        const amount = page.getByText(text, { exact: true });
        await amount.scrollIntoViewIfNeeded();
        await expect(amount).toBeInViewport({ ratio: 1 });
      }
    }
  },
  {
    name: "transactions: search bar stays one row with any number of filters",
    url: "/transactions",
    open: async (page) => {
      const { width, height } = page.viewportSize()!;
      await expectSingleRowSearchBar(page);
      if (width === 390) {
        await page.setViewportSize({ width: 430, height });
        await page.reload();
        await expectSingleRowSearchBar(page);
        await page.setViewportSize({ width, height });
      }
    }
  },
  {
    name: "investment account: Accepts crypto checkbox",
    url: "/accounts/acc-invest",
    open: async (page) => {
      await page.getByRole("checkbox", { name: "Accepts crypto" }).check();
    }
  },
  {
    name: "investment account: large negative cash beside its total",
    url: "/accounts/acc-invest",
    open: async (page) => {
      await expect(page.getByText(/Negative cash/)).toBeVisible();
    }
  },
  {
    name: "crypto account: new holding with the Crypto or Cash selector",
    url: "/accounts/acc-wallet",
    open: async (page) => {
      await page.getByRole("tab", { name: "Holdings" }).click();
      await page.getByRole("button", { name: "Add holding" }).click();
      await page.getByLabel("New holding 1 type").selectOption("fiat");
    }
  },
  {
    name: "account transactions: long filter chips do not widen the page",
    url: "/accounts/acc-checking",
    open: async (page) => {
      await page.getByRole("tab", { name: "Transactions" }).click();
      await expectChipsContained(page);
    }
  },
  {
    name: "group transactions: long filter chips do not widen the page",
    url: "/groups/grp-1",
    open: async (page) => {
      await page.getByRole("tab", { name: "Transactions" }).click();
      await expectChipsContained(page);
    }
  },
  {
    name: "transactions: filter editor open",
    url: "/transactions",
    open: async (page) => {
      await page.getByRole("button", { name: "Filter, group, and sort" }).click();
      await page.getByRole("button", { name: "Edit filters" }).click();
      const dialog = page.getByRole("dialog", { name: "Filters" });
      await dialog.getByRole("button", { name: "+ Condition" }).click();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await page.getByRole("button", { name: "Filter, group, and sort" }).click();
      await page.getByRole("button", { name: "Edit filters" }).click();
      await dialog.getByRole("button", { name: "+ Condition" }).click();
    }
  },
  {
    name: "transactions: add transaction form",
    url: "/transactions/new",
    open: async (page) => {
      const sharing = page.getByRole("tab", { name: "Sharing" });
      await sharing.click();
      await expect(sharing).toHaveAttribute("aria-selected", "true");
    }
  },
  { name: "accounts: last card actions menu stays in the viewport", url: "/accounts", open: openLastCardMenu(/\/accounts$/) },
  { name: "groups: last card actions menu stays in the viewport", url: "/groups", open: openLastCardMenu(/\/groups$/) },
  ...cardHoverScenarios,
  ...deleteDialogScenarios,
  {
    name: "card hover: a card that cannot be opened stays flat",
    url: "/groups/grp-1",
    open: async (page) => {
      await page.getByRole("tab", { name: "Members" }).click();
      await hoverCard(page, page.getByRole("button", { name: /^Actions for / }), false);
    }
  },
  {
    name: "group members: open row actions menu",
    url: "/groups/grp-1",
    open: async (page) => {
      await page.getByRole("tab", { name: "Members" }).click();
      await page.getByRole("button", { name: /^Actions for / }).last().click();
      await page.getByRole("menuitem", { name: "Remove member" }).waitFor();
    }
  },
  {
    name: "group members: add member modal with search results",
    url: "/groups/grp-1",
    open: async (page) => {
      await page.getByRole("tab", { name: "Members" }).click();
      await page.getByRole("button", { name: "Add member" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Find app user").fill("sam");
      await dialog.getByRole("button", { name: "Add member" }).first().waitFor();
    }
  },
  {
    name: "group: leave group confirmation dialog",
    url: "/groups/grp-1",
    open: async (page) => {
      await page.getByRole("button", { name: "Record actions" }).click();
      await page.getByRole("menuitem", { name: "Leave group" }).click();
      await page.getByRole("dialog").waitFor();
    }
  },
  {
    name: "notifications bell: opens the full page below lg, the dropdown at lg and up",
    url: "/",
    open: async (page) => {
      await page.getByRole("button", { name: "Notifications" }).click();
      if ((page.viewportSize()?.width ?? 0) < 1024) {
        await expect(page).toHaveURL(/\/notifications$/);
        await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
      } else {
        await expect(page).toHaveURL(/\/$/);
        await expect(page.getByRole("button", { name: "Mark all read" })).toBeVisible();
      }
    }
  },
  {
    name: "notification model form: copy buttons sit under their value below sm",
    url: "/notification-models/nm-1",
    open: async (page) => {
      for (const name of ["Copy endpoint URL", "Copy request example"]) {
        const button = page.getByRole("button", { name });
        const buttonBox = (await button.boundingBox())!;
        const valueBox = (await button.locator("xpath=../..").locator("code").boundingBox())!;
        const stacked = buttonBox.y >= valueBox.y + valueBox.height;
        expect(stacked).toBe((page.viewportSize()?.width ?? 0) < 640);
      }
    }
  }
];
