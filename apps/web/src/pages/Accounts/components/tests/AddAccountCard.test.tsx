import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { useAccountProviderSync } from "../../hooks/useAccountProviderSync";
import { AddAccountCard } from "../AddAccountCard";

const API_URL = "http://localhost:4000";

vi.mock("../../utils/syncfyWidget", () => ({ openSyncfyWidget: vi.fn() }));

function Harness() {
  const sync = useAccountProviderSync();
  return (
    <>
      <button
        onClick={() => {
          sync.setAddMode("sync");
          sync.setIsFormOpen(true);
        }}
      >
        Open form
      </button>
      <button
        onClick={() => {
          sync.setAddMode(null);
          sync.setIsFormOpen(true);
        }}
      >
        Open chooser
      </button>
      <AddAccountCard sync={sync} />
    </>
  );
}

function renderHarness() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Harness />} />
          <Route path="/accounts/new" element={<p>New account view</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function mockBaseline() {
  server.use(
    http.get(`${API_URL}/providers/connectors`, () =>
      HttpResponse.json({
        connectors: [
          {
            provider: "syncfy",
            connectorId: "conn-1",
            title: "Example Bank",
            description: "Connect via Syncfy",
            country: "US",
            category: "bank",
            coverageLabel: "Popular"
          }
        ]
      })
    ),
    http.get(`${API_URL}/providers/accounts`, () =>
      HttpResponse.json({ accounts: [] })
    ),
    http.get(`${API_URL}/accounts`, () => HttpResponse.json({ accounts: [] }))
  );
}

describe("AddAccountCard", () => {
  it("renders nothing when the panel is closed", () => {
    mockBaseline();
    renderHarness();
    expect(screen.queryByText("Sync accounts")).not.toBeInTheDocument();
  });

  it("shows the sync panel without a manual-account form in sync mode", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open form" }));

    expect(
      screen.getByRole("heading", { name: "Sync accounts" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Manual account/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
  });

  it("renders the chooser with both options when no mode is selected", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open chooser" }));

    expect(
      screen.getByRole("heading", { name: "Add account" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Manual account/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Sync accounts/ })
    ).toBeInTheDocument();
  });

  it("Manual account closes the form and navigates to /accounts/new", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open chooser" }));
    await user.click(screen.getByRole("button", { name: /Manual account/ }));

    expect(await screen.findByText("New account view")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Add account" })
    ).not.toBeInTheDocument();
  });

  it("Sync accounts switches to the provider panel when bank sync is available", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open chooser" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Sync accounts/ })
      ).not.toHaveAttribute("aria-disabled")
    );
    await user.click(screen.getByRole("button", { name: /Sync accounts/ }));

    expect(
      screen.getByRole("heading", { name: "Sync accounts" })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText("Example Bank")).toBeInTheDocument()
    );
  });

  it("Sync accounts is aria-disabled and does nothing when bank sync is unavailable", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/providers/connectors`, () =>
        HttpResponse.json({ connectors: [] })
      )
    );
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open chooser" }));
    const syncOption = screen.getByRole("button", { name: /Sync accounts/ });
    await waitFor(() =>
      expect(syncOption).toHaveAttribute("aria-disabled", "true")
    );
    await user.click(syncOption);

    expect(
      screen.getByRole("heading", { name: "Add account" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Sync accounts" })
    ).not.toBeInTheDocument();
  });

  it("closes the panel via Cancel", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open form" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByText("Sync accounts")).not.toBeInTheDocument();
  });

  it("lists connectors and starts a connection on click", async () => {
    mockBaseline();
    server.use(
      http.post(`${API_URL}/providers/connections`, () =>
        HttpResponse.json({
          connection: {
            provider: "syncfy",
            institutionName: "Example Bank",
            url: "https://example.com/connect"
          }
        })
      )
    );
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, assign: vi.fn() }
    });
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open form" }));

    await waitFor(() =>
      expect(screen.getByText("Example Bank")).toBeInTheDocument()
    );
    await user.click(screen.getByText("Example Bank").closest("button")!);

    await waitFor(() =>
      expect(window.location.assign).toHaveBeenCalledWith(
        "https://example.com/connect"
      )
    );

    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation
    });
  });

  it("formats the provider account type as a readable label", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/providers/accounts`, () =>
        HttpResponse.json({
          accounts: [
            {
              id: "pa-2",
              provider: "syncfy",
              name: "Card Account",
              type: "credit_card",
              currency: "USD",
              balance: 10,
              status: "pending"
            }
          ]
        })
      )
    );
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open form" }));

    expect(await screen.findByText(/Credit card · USD/)).toBeInTheDocument();
  });

  it("shows discovered provider accounts, auto-selected as they arrive", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/providers/accounts`, () =>
        HttpResponse.json({
          accounts: [
            {
              id: "pa-1",
              provider: "syncfy",
              name: "Discovered Checking",
              type: "checking",
              currency: "USD",
              balance: 250,
              status: "pending"
            }
          ]
        })
      )
    );
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open form" }));

    await waitFor(() =>
      expect(screen.getByText("Discovered Checking")).toBeInTheDocument()
    );
    expect(screen.getByText(/Balance \$250\.00/)).toBeInTheDocument();
    // Newly-discovered provider accounts are auto-selected by the hook, so
    // both the checkbox and the confirm button start already enabled.
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(
      screen.getByRole("button", { name: "Add selected accounts" })
    ).not.toBeDisabled();

    await user.click(screen.getByRole("checkbox"));

    expect(
      screen.getByRole("button", { name: "Add selected accounts" })
    ).toBeDisabled();
  });

  it("shows 'No discovered accounts yet.' when the provider list is empty", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open form" }));

    await waitFor(() =>
      expect(
        screen.getByText(/No discovered accounts yet\./)
      ).toBeInTheDocument()
    );
  });

  it("confirms selected provider accounts", async () => {
    mockBaseline();
    server.use(
      http.get(`${API_URL}/providers/accounts`, () =>
        HttpResponse.json({
          accounts: [
            {
              id: "pa-1",
              provider: "syncfy",
              name: "Discovered Checking",
              type: "checking",
              currency: "USD",
              balance: 250,
              status: "pending"
            }
          ]
        })
      ),
      http.post(`${API_URL}/providers/accounts/confirm`, () =>
        HttpResponse.json({ accounts: [] })
      )
    );
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open form" }));
    await waitFor(() =>
      expect(screen.getByText("Discovered Checking")).toBeInTheDocument()
    );
    // Already auto-selected by the hook when the provider account arrived.
    expect(screen.getByRole("checkbox")).toBeChecked();

    await user.click(
      screen.getByRole("button", { name: "Add selected accounts" })
    );

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Add selected accounts" })
      ).toBeDisabled()
    );
  });

  it("disables Refresh with a tooltip, and makes no provider calls, when no connectors are available", async () => {
    mockBaseline();
    const providerCalls = vi.fn();
    server.use(
      http.get(`${API_URL}/providers/connectors`, () =>
        HttpResponse.json({ connectors: [] })
      ),
      http.post(`${API_URL}/providers/connections`, () => {
        providerCalls();
        return HttpResponse.json({});
      }),
      http.get(`${API_URL}/providers/accounts`, () => {
        providerCalls();
        return HttpResponse.json({ accounts: [] });
      })
    );
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open form" }));
    const refresh = screen.getByRole("button", { name: "Refresh" });
    await waitFor(() =>
      expect(refresh).toHaveAttribute("aria-disabled", "true")
    );

    await user.click(refresh);
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "Bank synchronization is temporarily unavailable."
    );
    expect(providerCalls).not.toHaveBeenCalled();
  });

  it("keeps Refresh enabled when connectors exist", async () => {
    mockBaseline();
    const user = userEvent.setup();
    renderHarness();

    await user.click(screen.getByRole("button", { name: "Open form" }));

    await waitFor(() =>
      expect(screen.getByText("Example Bank")).toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: "Refresh" })).not.toHaveAttribute(
      "aria-disabled"
    );
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
