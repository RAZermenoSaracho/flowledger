import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, delay, http } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { server } from "../mocks/server";
import {
  API_URL,
  transaction,
  transactions,
  listQueries,
  renderAt,
  next,
  previous,
  heading,
  open,
  smallPages,
  setTransactions,
  resetRecordNavigation
} from "../utils/recordNavigationFixtures";

/** Holds the next list request, answering with the third record once released. */
function holdNextWindow() {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  server.use(
    http.get(`${API_URL}/transactions`, async () => {
      await released;
      return HttpResponse.json({ data: [transactions[2]], meta: { total: 5 } });
    }, { once: true })
  );
  return () => release();
}

beforeEach(resetRecordNavigation);

describe("previous and next on a transaction", () => {
  it("follows the filtered list, keeps focus on the used button and wraps at the ends", async () => {
    setTransactions([
      transaction("alpha", "Cafe one"),
      transaction("x", "Rent"),
      transaction("bravo", "Cafe two"),
      transaction("charlie", "Cafe three")
    ]);
    const actor = renderAt("/transactions");
    await screen.findByRole("link", { name: /Rent/ });
    await actor.type(screen.getByRole("searchbox", { name: "Search transactions" }), "Cafe{Enter}");
    await waitFor(() => expect(screen.queryByRole("link", { name: /Rent/ })).not.toBeInTheDocument());
    await open(actor, /Cafe two/);

    expect(await screen.findByText("2 of 3")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Cafe three")).toBeInTheDocument();
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(next()).toHaveFocus();

    await actor.click(next());
    expect(await heading("Cafe one")).toBeInTheDocument();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    await actor.click(previous());
    expect(await heading("Cafe three")).toBeInTheDocument();
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Rent/ })).not.toBeInTheDocument();
  });

  it("returns focus to the button that was used", async () => {
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await actor.click(await screen.findByRole("button", { name: "Next record" }));
    expect(await heading("Charlie")).toBeInTheDocument();
    expect(next()).toHaveFocus();
  });

  it("crosses page edges in both directions with the list's filters and sorting", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    expect(await screen.findByText("2 of 5")).toBeInTheDocument();
    const listSort = listQueries.at(-1)!.sort;

    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();
    expect(screen.getByText("3 of 5")).toBeInTheDocument();
    expect(listQueries.at(-1)!.sort).toEqual(listSort);
    expect(listQueries.at(-1)!.pagination!.limit).toBeLessThanOrEqual(12);

    await actor.click(previous());
    expect(await heading("Bravo")).toBeInTheDocument();
    expect(screen.getByText("2 of 5")).toBeInTheDocument();
  });

  it("does not skip a record when the current one has left the filter", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    setTransactions(transactions.filter((row) => row.id !== "alpha"));

    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();
    expect(screen.getByText("2 of 4")).toBeInTheDocument();
  });

  it("wraps to the first record when the list has shrunk since it was opened", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    setTransactions(transactions.slice(0, 2));

    await actor.click(next());
    expect(await heading("Alpha")).toBeInTheDocument();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
  });

  it("disables both once only the open record is left", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    setTransactions([transactions[1]!]);

    await actor.click(next());
    expect(await screen.findByText("1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Only one record in this list.")).toHaveAttribute("aria-live", "polite");
    expect(next()).toBeDisabled();
    expect(previous()).toBeDisabled();
    expect(screen.getByRole("heading", { level: 1, name: "Bravo" })).toBeInTheDocument();
  });

  it("wraps across the pages of a filtered and sorted list and continues from there", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await screen.findByText("1 of 5");
    const listSort = listQueries.at(-1)!.sort;
    const before = listQueries.length;

    await actor.click(previous());
    expect(await heading("Echo")).toBeInTheDocument();
    expect(screen.getByText("5 of 5")).toBeInTheDocument();
    expect(listQueries.slice(before)).toEqual([expect.objectContaining({ sort: listSort, pagination: { kind: "range", offset: 4, limit: 2 } })]);

    await actor.click(previous());
    expect(await heading("Delta")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Echo")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Alpha")).toBeInTheDocument();
    expect(screen.getByText("1 of 5")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Bravo")).toBeInTheDocument();
  });

  it("finds the real last record when records were added or deleted since the list was opened", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await screen.findByText("1 of 5");
    setTransactions([...transactions, transaction("foxtrot", "Foxtrot"), transaction("golf", "Golf")]);

    await actor.click(previous());
    expect(await heading("Golf")).toBeInTheDocument();
    expect(screen.getByText("7 of 7")).toBeInTheDocument();

    await actor.click(next());
    await screen.findByText("1 of 7");
    setTransactions(transactions.slice(0, 3));
    await actor.click(previous());
    expect(await heading("Charlie")).toBeInTheDocument();
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
  });

  it.each([
    ["the fetch fails", () => HttpResponse.json({ error: "boom" }, { status: 500 })],
    ["the fetch comes back empty", () => HttpResponse.json({ data: [], meta: { total: 0 } })]
  ])("stays, keeping the draft, when %s at the wrap", async (_case, response) => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await screen.findByText("1 of 5");
    await actor.type(await screen.findByLabelText("Name"), " edited");
    server.use(http.get(`${API_URL}/transactions`, response));

    await actor.click(previous());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the previous record.");
    expect(screen.getByLabelText("Name")).toHaveValue("Alpha edited");
    expect(screen.getByText("1 of 5")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Discard changes" })).not.toBeInTheDocument();
  });

  it("asks before wrapping over unsaved edits", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await actor.type(await screen.findByLabelText("Name"), " edited");

    await actor.click(previous());
    await actor.click(await screen.findByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Alpha edited");

    await actor.click(previous());
    await actor.click(await screen.findByRole("button", { name: "Discard changes" }));
    expect(await screen.findByDisplayValue("Echo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });

  it("returns to the list in one browser Back after wrapping", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await actor.click(await screen.findByRole("button", { name: "Previous record" }));
    await heading("Echo");

    await actor.click(screen.getByRole("button", { name: "History back" }));
    expect(await screen.findByRole("link", { name: /Alpha/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Transactions" })).toBeInTheDocument();
  });

  it("follows the displayed order of a grouped list", async () => {
    setTransactions([transaction("alpha", "Alpha", "Rent"), transaction("bravo", "Bravo", "Food"), transaction("charlie", "Charlie", "Rent")]);
    const actor = renderAt("/transactions");
    await screen.findByRole("link", { name: /Alpha/ });
    await actor.click(screen.getByRole("button", { name: "Filter, group, and sort" }));
    await actor.click(screen.getByRole("checkbox", { name: "Category" }));
    await open(actor, /Bravo/);

    expect(await screen.findByText("1 of 3")).toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Alpha")).toBeInTheDocument();
  });

  it("shows no controls on a record opened by address", async () => {
    renderAt("/transactions/bravo");
    expect(await heading("Bravo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next record" })).not.toBeInTheDocument();
  });

  it("keeps the controls on reload, when history still holds the list", async () => {
    renderAt({ pathname: "/transactions/bravo", state: { owner: "user-1", from: "/transactions", pager: { ids: ["alpha", "bravo"], offset: 0, total: 2 } } });
    expect(await screen.findByText("2 of 2")).toBeInTheDocument();
  });

  it("shows not found, with the controls, for a neighbour that is gone", async () => {
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await screen.findByText("1 of 5");
    setTransactions(transactions.filter((row) => row.id !== "bravo"));

    await actor.click(next());
    expect(await screen.findByRole("heading", { name: "Transaction not found" })).toBeInTheDocument();
    expect(screen.queryByText("Bravo")).not.toBeInTheDocument();
    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();
  });

  it("asks before leaving unsaved edits and never carries them over", async () => {
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await actor.type(await screen.findByLabelText("Name"), " edited");

    await actor.click(next());
    await actor.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Alpha edited");

    await actor.click(next());
    await actor.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(await screen.findByDisplayValue("Bravo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    await actor.click(previous());
    expect(await screen.findByDisplayValue("Alpha")).toBeInTheDocument();
  });

  it("keeps the controls across tab switches", async () => {
    const actor = renderAt("/transactions");
    await open(actor, /Alpha/);
    await actor.click(await screen.findByRole("tab", { name: "Sharing" }));
    expect(screen.getByText("1 of 5")).toBeInTheDocument();
  });

  it("alerts when the next window cannot be fetched and allows a retry", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    server.use(http.get(`${API_URL}/transactions`, () => HttpResponse.json({ error: "boom" }, { status: 500 }), { once: true }));

    await actor.click(next());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the next record.");
    await actor.click(next());
    expect(await heading("Charlie")).toBeInTheDocument();
  });

  it("takes one step on rapid clicks", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    // Held, so the response cannot arrive between the two clicks and make the second one a new step.
    const release = holdNextWindow();
    const before = listQueries.length;

    await actor.dblClick(next());
    release();
    expect(await heading("Charlie")).toBeInTheDocument();
    // The held handler records nothing, so any query here is a second fetch.
    expect(listQueries.length).toBe(before);
  });

  it("confirms at the moment of moving when the user edited while the window loaded", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    const release = holdNextWindow();

    await actor.click(next());
    await actor.type(screen.getByLabelText("Name"), " edited");
    release();

    await actor.click(await screen.findByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Bravo edited");
  });

  it("does not move a user who left while the window was loading", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    const release = holdNextWindow();

    await actor.click(next());
    await actor.click(screen.getByRole("link", { name: "Back" }));
    release();
    await delay(120);
    expect(screen.queryByRole("heading", { level: 1, name: "Charlie" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Transactions" })).toBeInTheDocument();
  });
});

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => transaction(`r${i + 1}`, `Row ${String(i + 1).padStart(2, "0")}`));
const row = (n: number) => `Row ${String(n).padStart(2, "0")}`;

/** Opens the transaction list on the window of `limit` rows starting after `offset`. */
function renderListAt(offset: number, limit: number, owner = "user-1") {
  window.localStorage.setItem("flowledger:list-limit:transactions", String(limit));
  const query = {
    domain: { type: "group", id: "root", connector: "and", children: [] },
    sort: [{ field: "date", direction: "desc" }]
  };
  return renderAt({ pathname: "/transactions", state: { owner, views: { transactions: { query, offset } } } });
}

const openRow = (actor: ReturnType<typeof userEvent.setup>, n: number) => open(actor, new RegExp(row(n)));
const notice = () => screen.queryByText(/some records may have been passed over/);

describe("page edges with small windows", () => {
  it.each([
    [10, 5, 15, "Next record", 16],
    [10, 5, 11, "Previous record", 10],
    [2, 2, 4, "Next record", 5],
    [2, 2, 3, "Previous record", 2]
  ])("from offset %i with %i rows, row %i steps to the adjacent one (%s)", async (offset, limit, from, button, to) => {
    setTransactions(rows(30));
    const actor = renderListAt(offset, limit);
    await openRow(actor, from);
    await actor.click(await screen.findByRole("button", { name: button }));
    expect(await heading(row(to))).toBeInTheDocument();
    expect(screen.getByText(`${to} of 30`)).toBeInTheDocument();
  });
});

describe("records leaving the filter while stepping", () => {
  const remove = (...numbers: number[]) => {
    setTransactions(transactions.filter((item) => !numbers.map((n) => `r${n}`).includes(item.id)));
  };
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  it("skips none when every record of the first window left while being reviewed", async () => {
    setTransactions(rows(40));
    const actor = renderListAt(0, 12);
    await openRow(actor, 1);
    for (let n = 1; n <= 12; n += 1) {
      await heading(row(n));
      remove(n);
      await actor.click(await screen.findByRole("button", { name: "Next record" }));
    }
    expect(await heading(row(13))).toBeInTheDocument();
    expect(screen.getByText("1 of 28")).toBeInTheDocument();
    expect(notice()).not.toBeInTheDocument();
  });

  it("says so when no held record is left to check the next window against", async () => {
    setTransactions(rows(60));
    const actor = renderListAt(12, 12);
    await openRow(actor, 24);
    await screen.findByText("24 of 60");
    remove(...range(13, 24));
    await actor.click(next());
    expect(await heading(row(25))).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
    // The status mounts with its text, so the buttons describe it too.
    expect(next()).toHaveAccessibleDescription(/of 48 The list changed/);
    expect(previous()).toHaveAccessibleDescription(/of 48 The list changed/);
  });

  it.each([
    ["before the held window", range(1, 15)],
    ["at the end of the held window", range(26, 40)],
    ["at the start of the held window", range(21, 35)]
  ])("reaches the next record exactly when 15 left %s", async (_where, removed) => {
    setTransactions(rows(60));
    const actor = renderListAt(20, 20);
    await openRow(actor, 40);
    await screen.findByText("40 of 60");
    remove(...removed);
    await actor.click(next());
    expect(await heading(row(41))).toBeInTheDocument();
    expect(notice()).not.toBeInTheDocument();
  });

  it("goes back, not forward, when more than a window left before the held one", async () => {
    setTransactions(rows(60));
    const actor = renderListAt(20, 5);
    await openRow(actor, 21);
    await screen.findByText("21 of 60");
    remove(...range(1, 15));
    await actor.click(previous());
    expect(await heading(row(20))).toBeInTheDocument();
    expect(screen.getByText("5 of 45")).toBeInTheDocument();
  });

  it("goes back and says so when the whole held window left", async () => {
    setTransactions(rows(60));
    const actor = renderListAt(20, 12);
    await openRow(actor, 21);
    await screen.findByText("21 of 60");
    remove(...range(21, 32));
    await actor.click(previous());
    expect(await heading(row(20))).toBeInTheDocument();
    expect(notice()).toBeInTheDocument();
  });
});

describe("focus and announcement", () => {
  it("describes both buttons with the position", async () => {
    renderAt({ pathname: "/transactions/bravo", state: { owner: "user-1", from: "/transactions", pager: { ids: ["alpha", "bravo"], offset: 0, total: 2 } } });
    expect(await screen.findByRole("button", { name: "Next record" })).toHaveAccessibleDescription("Bravo 2 of 2");
    expect(previous()).toHaveAccessibleDescription("Bravo 2 of 2");
  });

  it("returns focus to the used button after a failed fetch", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    server.use(
      http.get(`${API_URL}/transactions`, async () => {
        await delay(50);
        return HttpResponse.json({ error: "boom" }, { status: 500 });
      }, { once: true })
    );
    await actor.click(next());
    // A browser drops focus from a button once it is disabled; jsdom does not.
    const back = screen.getByRole("link", { name: "Back" });
    back.focus();
    back.blur();
    expect(document.body).toHaveFocus();
    await screen.findByRole("alert");
    await waitFor(() => expect(next()).toHaveFocus());
  });

  it("keeps focus on the used button when it wraps a shrunk list", async () => {
    smallPages();
    const actor = renderAt("/transactions");
    await open(actor, /Bravo/);
    await screen.findByText("2 of 5");
    setTransactions(transactions.slice(0, 2));
    await actor.click(next());
    await screen.findByText("1 of 2");
    await waitFor(() => expect(next()).toHaveFocus());
  });
});
