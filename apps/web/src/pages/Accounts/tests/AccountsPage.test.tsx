import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../tests/utils/renderWithProviders";
import { server } from "../../../tests/mocks/server";
import type { Account } from "../../../types/accounts.types";
import { AccountsPage } from "../AccountsPage";

vi.mock("../utils/syncfyWidget", () => ({ openSyncfyWidget: vi.fn() }));

const API_URL = "http://localhost:4000";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "acc-1",
    name: "Checking",
    type: "checking",
    currency: "USD",
    initialBalance: "500",
    currentBalance: "500",
    isArchived: false,
    source: "manual",
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides
  };
}

function mockBaseline(accounts: Account[] = []) {
  server.use(
    http.post(
      `${API_URL}/auth/refresh`,
      () => new HttpResponse(null, { status: 401 })
    ),
    http.get(`${API_URL}/accounts`, () => HttpResponse.json({ accounts })),
    http.get(`${API_URL}/providers/connectors`, () =>
      HttpResponse.json({ connectors: [] })
    ),
    http.get(`${API_URL}/providers/accounts`, () =>
      HttpResponse.json({ accounts: [] })
    )
  );
}

describe("AccountsPage", () => {
  it("renders accounts and keeps the sync panel closed by default", async () => {
    mockBaseline([makeAccount()]);
    renderWithProviders(<AccountsPage />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByText("Checking")).toBeInTheDocument()
    );
    expect(
      screen.queryByRole("heading", { name: "Sync accounts" })
    ).not.toBeInTheDocument();
  });

  it("shows 'No accounts found.' when the list is empty", async () => {
    mockBaseline([]);
    renderWithProviders(<AccountsPage />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByText("No accounts found.")).toBeInTheDocument()
    );
  });

  it("opens the Add account chooser without navigating", async () => {
    mockBaseline([]);
    const user = userEvent.setup();
    renderWithProviders(
      <Routes>
        <Route path="/" element={<AccountsPage />} />
        <Route path="/accounts/new" element={<p>New account view</p>} />
      </Routes>,
      { withAuth: true }
    );

    await waitFor(() =>
      expect(screen.getByText("No accounts found.")).toBeInTheDocument()
    );
    await user.click(
      screen.getAllByRole("button", { name: "Add account" })[0]!
    );

    expect(
      screen.getByRole("heading", { name: "Add account" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Manual account/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Sync accounts/ })
    ).toBeInTheDocument();
    expect(screen.queryByText("New account view")).not.toBeInTheDocument();
  });

  it("has no standalone Sync accounts button in the list header", async () => {
    mockBaseline([]);
    renderWithProviders(<AccountsPage />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByText("No accounts found.")).toBeInTheDocument()
    );
    expect(
      screen.queryByRole("button", { name: /Sync accounts/ })
    ).not.toBeInTheDocument();
  });

  it("Add account then Manual account lands on /accounts/new", async () => {
    mockBaseline([]);
    const user = userEvent.setup();
    renderWithProviders(
      <Routes>
        <Route path="/" element={<AccountsPage />} />
        <Route path="/accounts/new" element={<p>New account view</p>} />
      </Routes>,
      { withAuth: true }
    );

    await waitFor(() =>
      expect(screen.getByText("No accounts found.")).toBeInTheDocument()
    );
    await user.click(
      screen.getAllByRole("button", { name: "Add account" })[0]!
    );
    await user.click(screen.getByRole("button", { name: /Manual account/ }));

    expect(await screen.findByText("New account view")).toBeInTheDocument();
  });

  it("opens the sync panel from the chooser, without a manual form", async () => {
    mockBaseline([]);
    server.use(
      http.get(`${API_URL}/providers/connectors`, () =>
        HttpResponse.json({
          connectors: [
            {
              provider: "syncfy",
              connectorId: "c1",
              title: "Bank",
              description: "d",
              country: "MX",
              category: "bank",
              coverageLabel: "Popular"
            }
          ]
        })
      )
    );
    const user = userEvent.setup();
    renderWithProviders(<AccountsPage />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByText("No accounts found.")).toBeInTheDocument()
    );
    await user.click(
      screen.getAllByRole("button", { name: "Add account" })[0]!
    );
    const syncOption = screen.getByRole("button", { name: /Sync accounts/ });
    await waitFor(() =>
      expect(syncOption).not.toHaveAttribute("aria-disabled")
    );
    await user.click(syncOption);

    expect(
      screen.getByRole("heading", { name: "Sync accounts" })
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  });

  it("does not open the sync panel when bank sync is unavailable", async () => {
    mockBaseline([]);
    const user = userEvent.setup();
    renderWithProviders(<AccountsPage />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByText("No accounts found.")).toBeInTheDocument()
    );
    await user.click(
      screen.getAllByRole("button", { name: "Add account" })[0]!
    );
    await user.click(screen.getByRole("button", { name: /Sync accounts/ }));

    expect(
      screen.queryByRole("heading", { name: "Sync accounts" })
    ).not.toBeInTheDocument();
  });

  it("groups accounts by type when 'Group by Type' is active", async () => {
    mockBaseline([
      makeAccount({ id: "acc-1", name: "Checking", type: "checking" }),
      makeAccount({ id: "acc-2", name: "Savings", type: "savings" })
    ]);
    const user = userEvent.setup();
    renderWithProviders(<AccountsPage />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByText("Checking")).toBeInTheDocument()
    );
    await user.click(
      screen.getByRole("button", { name: "Filter, group, and sort" })
    );
    await user.click(screen.getByLabelText("Type"));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 3, name: "Checking / debit" })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 3, name: "Savings" })
      ).toBeInTheDocument();
    });
  });

  it("groups accounts by source (Manual/Synced) when active", async () => {
    mockBaseline([
      makeAccount({ id: "acc-1", name: "Checking", source: "manual" }),
      makeAccount({ id: "acc-2", name: "Linked account", source: "synced" })
    ]);
    const user = userEvent.setup();
    renderWithProviders(<AccountsPage />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByText("Checking")).toBeInTheDocument()
    );
    await user.click(
      screen.getByRole("button", { name: "Filter, group, and sort" })
    );
    await user.click(screen.getByLabelText("Source"));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 3, name: "Manual" })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 3, name: "Synced" })
      ).toBeInTheDocument();
    });
  });

  it("links each account row to its own view", async () => {
    mockBaseline([makeAccount()]);
    renderWithProviders(<AccountsPage />, { withAuth: true });

    const link = await screen.findByRole("link", { name: /Checking/ });
    expect(link).toHaveAttribute("href", "/accounts/acc-1");
  });

  it("shows the bank-sync notice only when no provider is available", async () => {
    mockBaseline([]);
    const notice =
      "Bank connections and synchronization are temporarily disabled. Your existing accounts and transactions remain available.";
    const { unmount } = renderWithProviders(<AccountsPage />, {
      withAuth: true
    });
    expect(await screen.findByText(notice)).toBeInTheDocument();
    unmount();

    server.use(
      http.get(`${API_URL}/providers/connectors`, () =>
        HttpResponse.json({
          connectors: [
            {
              provider: "syncfy",
              connectorId: "c1",
              title: "Bank",
              description: "d",
              country: "MX",
              category: "bank",
              coverageLabel: "Popular"
            }
          ]
        })
      )
    );
    renderWithProviders(<AccountsPage />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByText("No accounts found.")).toBeInTheDocument()
    );
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
  });
});

describe("AccountsPage card actions", () => {
  function renderList(accounts: Account[]) {
    mockBaseline(accounts);
    renderWithProviders(
      <Routes>
        <Route path="/" element={<AccountsPage />} />
        <Route path="/accounts/:id" element={<p>Account view</p>} />
      </Routes>,
      { withAuth: true }
    );
    return userEvent.setup();
  }

  async function openMenu(
    user: ReturnType<typeof userEvent.setup>,
    name: string
  ) {
    await user.click(
      await screen.findByRole("button", { name: `Actions for ${name}` })
    );
  }

  const menuLabels = () =>
    screen.getAllByRole("menuitem").map((item) => item.textContent);

  it("offers Archive or Restore by state, then Delete, without opening the account", async () => {
    const user = renderList([
      makeAccount(),
      makeAccount({ id: "acc-2", name: "Old", isArchived: true })
    ]);

    await openMenu(user, "Checking");
    expect(menuLabels()).toEqual(["Archive", "Delete"]);
    await user.keyboard("{Escape}");
    await openMenu(user, "Old");
    expect(menuLabels()).toEqual(["Restore", "Delete"]);
    expect(screen.queryByText("Account view")).not.toBeInTheDocument();
  });

  it("archives from the card, stays on the list and refreshes it", async () => {
    let archived = false;
    const user = renderList([makeAccount()]);
    server.use(
      http.get(`${API_URL}/accounts`, () =>
        HttpResponse.json({ accounts: archived ? [] : [makeAccount()] })
      ),
      http.post(`${API_URL}/accounts/acc-1/archive`, () => {
        archived = true;
        return HttpResponse.json({ account: {} });
      })
    );

    await openMenu(user, "Checking");
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));

    expect(await screen.findByText("No accounts found.")).toBeInTheDocument();
    expect(screen.queryByText("Account view")).not.toBeInTheDocument();
  });

  it("shows a refused archive on that card", async () => {
    const user = renderList([makeAccount()]);
    server.use(
      http.post(`${API_URL}/accounts/acc-1/archive`, () =>
        HttpResponse.json({ message: "Nope" }, { status: 409 })
      )
    );

    await openMenu(user, "Checking");
    await user.click(screen.getByRole("menuitem", { name: "Archive" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
  });

  it("deletes only after the typed confirmation, showing a refusal in the dialog", async () => {
    let requests = 0;
    const user = renderList([makeAccount({ transactionCount: 3 })]);
    server.use(
      http.delete(`${API_URL}/accounts/acc-1`, () => {
        requests += 1;
        return requests === 1
          ? HttpResponse.json({ message: "Try again" }, { status: 409 })
          : new HttpResponse(null, { status: 204 });
      })
    );

    await openMenu(user, "Checking");
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("3 transactions are kept");
    const confirm = screen.getByRole("button", { name: "Delete account" });
    expect(confirm).toBeDisabled();
    expect(requests).toBe(0);

    await user.type(
      screen.getByRole("textbox", { name: /to confirm/ }),
      "Checking"
    );
    await user.click(confirm);
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");

    await user.click(confirm);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(requests).toBe(2);
    expect(screen.queryByText("Account view")).not.toBeInTheDocument();
  });
});

describe("AccountsPage deleting an account that is already gone", () => {
  it("refreshes the list and keeps the dialog without Delete", async () => {
    let accounts = [makeAccount()];
    mockBaseline(accounts);
    server.use(
      http.get(`${API_URL}/accounts`, () => HttpResponse.json({ accounts })),
      http.delete(`${API_URL}/accounts/acc-1`, () => {
        accounts = [];
        return HttpResponse.json({ message: "Account not found" }, { status: 404 });
      })
    );
    renderWithProviders(<AccountsPage />, { withAuth: true });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Actions for Checking" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await user.type(screen.getByRole("textbox", { name: /to confirm/ }), "Checking");
    await user.click(screen.getByRole("button", { name: "Delete account" }));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Actions for Checking" })).not.toBeInTheDocument()
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Account not found");
    expect(screen.queryByRole("button", { name: "Delete account" })).not.toBeInTheDocument();
  });
});

describe("AccountsPage card actions on several accounts", () => {
  const accounts = [
    makeAccount(),
    makeAccount({ id: "acc-2", name: "Savings" })
  ];

  /** Holds a request open until `release` is called. */
  function gate() {
    let release!: () => void;
    const opened = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { opened, release };
  }

  async function choose(
    user: ReturnType<typeof userEvent.setup>,
    name: string,
    action: string
  ) {
    await user.click(
      await screen.findByRole("button", { name: `Actions for ${name}` })
    );
    await user.click(screen.getByRole("menuitem", { name: action }));
  }

  function setup() {
    mockBaseline(accounts);
    renderWithProviders(<AccountsPage />, { withAuth: true });
    return userEvent.setup();
  }

  it("keeps each account's pending state and error apart, naming the account", async () => {
    const first = gate();
    const user = setup();
    server.use(
      http.post(`${API_URL}/accounts/acc-1/archive`, async () => {
        await first.opened;
        return HttpResponse.json({ message: "Nope" }, { status: 409 });
      }),
      http.post(`${API_URL}/accounts/acc-2/archive`, () =>
        HttpResponse.json({ account: {} })
      )
    );

    await choose(user, "Checking", "Archive");
    await choose(user, "Savings", "Archive");
    await user.click(
      screen.getByRole("button", { name: "Actions for Checking" })
    );
    expect(screen.getByRole("menuitem", { name: "Archive" })).toBeDisabled();
    await user.keyboard("{Escape}");

    first.release();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Checking: Nope"
    );

    await choose(user, "Savings", "Archive");
    expect(screen.getByRole("alert")).toHaveTextContent("Checking: Nope");
  });

  it("leaves another account's delete dialog open when a cancelled delete finishes", async () => {
    const first = gate();
    let finished = false;
    const user = setup();
    server.use(
      http.delete(`${API_URL}/accounts/acc-1`, async () => {
        await first.opened;
        finished = true;
        return new HttpResponse(null, { status: 204 });
      })
    );

    await choose(user, "Checking", "Delete");
    await user.type(
      screen.getByRole("textbox", { name: /to confirm/ }),
      "Checking"
    );
    await user.click(screen.getByRole("button", { name: "Delete account" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await choose(user, "Savings", "Delete");

    first.release();
    await waitFor(() => expect(finished).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Type Savings to confirm"
    );
  });

  it("returns focus to the card's menu button when its dialog is cancelled", async () => {
    const user = setup();

    await choose(user, "Savings", "Delete");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(
      screen.getByRole("button", { name: "Actions for Savings" })
    ).toHaveFocus();
  });
});
