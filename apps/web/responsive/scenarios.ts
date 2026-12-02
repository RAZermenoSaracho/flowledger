import type { Page } from "@playwright/test";
import type { Variant } from "./fixtures/api";

/** A page state reached by interacting after load (dialogs, expanded forms, menus), audited like a route. */
export type Scenario = { name: string; url: string; variant?: Variant; open: (page: Page) => Promise<void> };

const openMenuItem = (label: RegExp) => async (page: Page) => {
  await page.locator("[aria-haspopup=menu]:visible").first().click();
  await page.getByRole("menuitem", { name: label }).first().click();
};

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
    name: "person debt: settlement request form expanded",
    url: "/debts/balances/user%3Auser-ana",
    open: async (page) => {
      await page.locator("summary", { hasText: "Request settlement" }).first().click();
    }
  },
  {
    name: "person debt: request reversal dialog",
    url: "/debts/balances/user%3Auser-ana",
    open: async (page) => {
      await page.getByRole("button", { name: /^Request reversal of settlement/ }).first().click();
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
    name: "transactions: add transaction form",
    url: "/transactions/new",
    open: async (page) => {
      await page.getByRole("tab").nth(1).click().catch(() => undefined);
    }
  }
];
