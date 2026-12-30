import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import type { Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeNotificationModel, notificationModelHandlers } from "../mocks/handlers";
import { server } from "../mocks/server";

const roots: Root[] = [];
vi.mock("react-dom/client", async (importOriginal) => {
  const actual = await importOriginal<{ default: typeof import("react-dom/client") }>();
  const createRoot: typeof actual.default.createRoot = (...args) => {
    const root = actual.default.createRoot(...args);
    roots.push(root);
    return root;
  };
  return { ...actual, default: { ...actual.default, createRoot }, createRoot };
});

const API_URL = "http://localhost:4000";

const user = {
  id: "user-1",
  name: "Jane",
  email: "jane@example.com",
  planType: "free",
  mobileSidebarSide: "left",
  preferredCurrency: "USD",
  createdAt: "",
  updatedAt: ""
};

const transaction = {
  id: "a",
  name: "Stored record",
  amount: "10",
  executionCurrency: "USD",
  exchangeRate: 1,
  amountInPreferredCurrency: 10,
  type: "expense",
  date: "2026-05-31T21:33:15.979Z",
  accountId: "a",
  categoryId: "cat-1",
  account: { id: "a", name: "Checking" },
  category: { id: "cat-1", name: "Food" },
  createdAt: "",
  updatedAt: ""
};

const account = {
  id: "a",
  name: "Stored record",
  type: "checking",
  identifier: "1234",
  currency: "USD",
  initialBalance: "0",
  currentBalance: "0",
  isArchived: false,
  source: "manual",
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z"
};

const model = makeNotificationModel({ id: "a", name: "Stored record" });

/** Answers every create only once `release` is called. */
function mockApi() {
  const held = { requests: 0, release: () => {} };
  const json = (path: string, body: Record<string, unknown>) =>
    http.get(`${API_URL}${path}`, () => HttpResponse.json(body));
  const create = (path: string, body: Record<string, unknown>) =>
    http.post(`${API_URL}${path}`, async () => {
      held.requests += 1;
      await new Promise<void>((resolve) => (held.release = resolve));
      return HttpResponse.json(body, { status: 201 });
    });
  server.use(...notificationModelHandlers());
  server.use(
    http.post(`${API_URL}/auth/refresh`, () => HttpResponse.json({ token: "tok", user })),
    json("/notifications/unread-count", { count: 0 }),
    json("/transactions/imported/pending-count", { count: 0 }),
    json("/transactions/a", { transaction }),
    json("/accounts", { accounts: [account] }),
    json("/categories", { categories: [] }),
    json("/groups", { groups: [] }),
    json("/currencies", { currencies: [], fiat: [], crypto: [] }),
    json("/providers/connectors", { connectors: [] }),
    json("/providers/accounts", { accounts: [] }),
    json("/notification-models/a", { model }),
    http.put(`${API_URL}/users/me/default-time-zone`, () => HttpResponse.json({ user })),
    create("/transactions", { transaction: { ...transaction, id: "new-1" } }),
    create("/accounts", { account: { ...account, id: "new-1" } }),
    create("/notification-models", { model: { ...model, id: "new-1" } })
  );
  return held;
}

async function go(path: string) {
  await act(async () => {
    // Numbered like the router's own entries: it can only block Back between those.
    window.history.pushState({ idx: window.history.state.idx + 1 }, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

const nameField = () => screen.findByLabelText("Name");

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()));
  document.body.innerHTML = "";
  vi.resetModules();
});

// Mounts `main.tsx` itself: AppLayout remounts the page per pathname, which both guarantees below depend on.
describe("new-record routes of the real app", () => {
  it.each([
    ["/transactions", "/transactions/new?amount=10"],
    ["/accounts", "/accounts/new"],
    ["/notification-models", "/notification-models/new"]
  ])("Back from %s/new neither carries the draft over nor lets a late save replace the record", async (base, newPath) => {
    const held = mockApi();
    document.body.innerHTML = '<div id="root"></div>';
    window.history.replaceState(null, "", `${base}/a`);
    const events = userEvent.setup();
    await act(async () => {
      await import("../../main");
    });
    await waitFor(async () => expect(await nameField()).toHaveValue("Stored record"), { timeout: 5000 });

    await go(newPath);
    await events.type(await nameField(), "Draft");
    await events.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(held.requests).toBe(1));

    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    await events.click(screen.getByRole("button", { name: "Discard changes" }));
    await waitFor(async () => expect(await nameField()).toHaveValue("Stored record"));

    await act(async () => {
      held.release();
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(window.location.pathname).toBe(`${base}/a`);
  });
});
