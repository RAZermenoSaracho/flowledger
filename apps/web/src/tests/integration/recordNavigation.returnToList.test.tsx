import { screen, within } from "@testing-library/react";
import { HttpResponse, delay, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { server } from "../mocks/server";
import {
  API_URL,
  transaction,
  account,
  slug,
  transactions,
  listQueries,
  renderAt,
  next,
  previous,
  heading,
  open,
  smallPages,
  setTransactions,
  resetRecordNavigation,
  names
} from "../utils/recordNavigationFixtures";

beforeEach(resetRecordNavigation);

describe("returning to the list", () => {
  it("restores search and page window from the back arrow after paging", async () => {
    smallPages();
    setTransactions([...names.map((name) => transaction(slug(name), `Cafe ${name}`)), transaction("x", "Rent")]);
    const actor = renderAt("/transactions");
    await screen.findByRole("link", { name: /Cafe Alpha/ });
    await actor.type(screen.getByRole("searchbox", { name: "Search transactions" }), "Cafe{Enter}");
    await open(actor, /Cafe Bravo/);
    await actor.click(await screen.findByRole("button", { name: "Next record" }));
    await heading("Cafe Charlie");

    await actor.click(screen.getByRole("link", { name: "Back" }));

    expect(await screen.findByRole("link", { name: /Cafe Charlie/ })).toBeInTheDocument();
    expect(screen.getByText("Name contains Cafe")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Cafe Alpha/ })).not.toBeInTheDocument();
    expect(listQueries.at(-1)!.pagination!.offset).toBe(2);
  });

  it("keeps a restored page window while the filter's options are still loading", async () => {
    smallPages();
    const domain = {
      type: "group",
      id: "root",
      connector: "and",
      children: [{ type: "condition", id: "c", fieldName: "accountId", operator: "=", value: "acc-a" }]
    };
    const query = {
      domain,
      where: { field: "accountId", op: "=", value: "acc-a" },
      sort: [{ field: "date", direction: "desc" }]
    };
    server.use(http.get(`${API_URL}/accounts`, async () => {
      await delay(50);
      return HttpResponse.json({ accounts: [account("acc-a", "Checking")] });
    }));
    renderAt({ pathname: "/transactions", state: { owner: "user-1", views: { transactions: { query, offset: 2 } } } });

    expect(await screen.findByRole("link", { name: /Charlie/ })).toBeInTheDocument();
    await delay(120);
    expect(screen.queryByRole("link", { name: /Alpha/ })).not.toBeInTheDocument();
    expect(listQueries.at(-1)!.pagination!.offset).toBe(2);
  });

  it("returns to the restored list after deleting the open record", async () => {
    smallPages();
    server.use(
      http.delete(`${API_URL}/transactions/:id`, ({ params }) => {
        setTransactions(transactions.filter((row) => row.id !== params.id));
        return new HttpResponse(null, { status: 204 });
      })
    );
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await actor.click(await screen.findByRole("button", { name: "Next record" }));
    await heading("Charlie");

    await actor.click(screen.getByRole("button", { name: "Record actions" }));
    await actor.click(screen.getByRole("menuitem", { name: "Delete" }));
    await actor.click(screen.getByRole("button", { name: "Delete transaction" }));

    expect(await screen.findByRole("link", { name: /Delta/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Alpha/ })).not.toBeInTheDocument();
  });

  it("restores search and grouping on browser Back", async () => {
    setTransactions([transaction("alpha", "Cafe one"), transaction("x", "Rent")]);
    const actor = renderAt("/transactions");
    await screen.findByRole("link", { name: /Rent/ });
    await actor.type(screen.getByRole("searchbox", { name: "Search transactions" }), "Cafe{Enter}");
    await actor.click(screen.getByRole("button", { name: "Filter, group, and sort" }));
    await actor.click(screen.getByRole("checkbox", { name: "Category" }));
    await open(actor, /Cafe one/);
    await heading("Cafe one");

    await actor.click(screen.getByRole("button", { name: "History back" }));

    expect(await screen.findByText("Name contains Cafe")).toBeInTheDocument();
    expect(screen.getByText("Group by Category")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Rent/ })).not.toBeInTheDocument();
  });
});

describe("the other record types", () => {
  it.each([
    ["accounts", "/accounts", /^Checking/, "Checking", "Savings", "Back to accounts"],
    ["groups", "/groups", /Home/, "Home", "Trip", "Back to groups"],
    ["shared expenses", "/debts?tab=sharedExpenses", /Dinner/, "Dinner", "Taxi", "Back to shared expenses"],
    ["balances", "/debts?tab=balances", /Sam/, "Sam", "Lee", "Back to balances"],
    ["notification models", "/notification-models", /Plata/, "Plata", "Nu", "Back to notification models"]
  ])("steps through %s and returns to the list", async (_label, list, link, first, second, back) => {
    const actor = renderAt(list);
    await open(actor, link);
    expect(await screen.findByText("1 of 2")).toBeInTheDocument();

    await actor.click(next());
    expect(await heading(new RegExp(`^${second}`))).toBeInTheDocument();
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    await actor.click(previous());
    expect(await heading(new RegExp(`^${first}`))).toBeInTheDocument();

    await actor.click(screen.getByRole("link", { name: back }));
    expect(await screen.findByRole("link", { name: link })).toBeInTheDocument();
  });

  it("steps through an account's Transactions tab and returns to that account with its own controls", async () => {
    const actor = renderAt("/accounts");
    await open(actor, /^Checking/);
    await actor.click(await screen.findByRole("tab", { name: "Transactions" }));
    await actor.click((await screen.findAllByRole("link", { name: "Bravo" }))[0]!);
    expect(await screen.findByText("2 of 5")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();

    await actor.click(screen.getByRole("link", { name: "Back" }));

    expect(await heading("Checking")).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Record navigation" })).getByText("1 of 2")).toBeInTheDocument();
  });
});

describe("history left by another user", () => {
  it("does not restore their search", async () => {
    renderAt({
      pathname: "/transactions",
      state: {
        owner: "user-2",
        views: {
          transactions: {
            query: {
              domain: { type: "group", id: "root", connector: "and", children: [{ type: "condition", id: "c", fieldName: "name", operator: "ilike", value: "secret" }] },
              where: { field: "name", op: "ilike", value: "secret" }
            }
          }
        }
      }
    });
    expect(await screen.findByRole("link", { name: /Alpha/ })).toBeInTheDocument();
    expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
  });

  it("does not offer their list's controls", async () => {
    renderAt({ pathname: "/transactions/bravo", state: { owner: "user-2", from: "/transactions", pager: { ids: ["alpha", "bravo"], offset: 0, total: 2 } } });
    expect(await heading("Bravo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next record" })).not.toBeInTheDocument();
  });
});
