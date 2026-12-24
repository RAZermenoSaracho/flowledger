import { expect, type Locator, type Page } from "@playwright/test";
import type { Variant } from "./fixtures/api";

/** A page state reached by interacting after load (dialogs, expanded forms, menus), audited like a route. */
export type Scenario = { name: string; url: string; variant?: Variant; open: (page: Page) => Promise<void> };

const openMenuItem = (label: RegExp) => async (page: Page) => {
  await page.locator("[aria-haspopup=menu]:visible").first().click();
  await page.getByRole("menuitem", { name: label }).first().click();
};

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

/** Interactive states audited in addition to the plain routes of `routeInventory`. */
export const scenarios: Scenario[] = [
  {
    name: "debts settled history: request reversal dialog",
    url: "/debts?tab=settled",
    open: async (page) => {
      await page.getByRole("button", { name: /^Request reversal of settlement/ }).first().click();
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
    name: "transactions: long filter chips stay inside the search box",
    url: "/transactions",
    open: async (page) => {
      const box = page.getByRole("searchbox", { name: "Search transactions" });
      for (const term of ["Quarterly insurance premium for the family car", "Supermarket weekly groceries run downtown", "Rent"]) {
        await box.fill(term);
        await box.press("Enter");
      }
      const removes = page.getByRole("button", { name: /^Remove .* filter$/ });
      await expect(removes).toHaveCount(3);
      if (page.viewportSize()!.width < 640) {
        for (const remove of await removes.all()) await expect(remove).toBeInViewport({ ratio: 1 });
      }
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
  }
];
