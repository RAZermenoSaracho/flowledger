import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { server } from "../../../tests/mocks/server";
import { renderWithProviders } from "../../../tests/utils/renderWithProviders";
import type { Notification } from "../../../types/notifications.types";
import { NotificationsPage } from "../NotificationsPage";

const API_URL = "http://localhost:4000";

function make(id: string, overrides: Partial<Notification> = {}): Notification {
  return {
    id, userId: "u", type: "group_member_added", title: `Title ${id}`, message: `Message ${id}`, readAt: null,
    metadata: null, createdAt: "2024-01-01T00:00:00.000Z", updatedAt: "2024-01-01T00:00:00.000Z", ...overrides
  };
}

function Probe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}</span>;
}

function mock(notifications: Notification[]) {
  server.use(
    http.get(`${API_URL}/notifications/unread-count`, () =>
      HttpResponse.json({ count: notifications.filter((n) => !n.readAt).length })
    ),
    http.get(`${API_URL}/notifications`, () => HttpResponse.json({ notifications }))
  );
}

function renderPage(route = "/notifications") {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="*" element={<span>elsewhere</span>} />
      </Routes>
      <Probe />
    </>,
    { route }
  );
}

describe("NotificationsPage", () => {
  it("renders the heading and the empty state", async () => {
    mock([]);
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Notifications" })).toBeInTheDocument();
    expect(await screen.findByText("No notifications yet.")).toBeInTheDocument();
  });

  it("shows an error state when loading fails", async () => {
    server.use(
      http.get(`${API_URL}/notifications/unread-count`, () => HttpResponse.json({ count: 0 })),
      http.get(`${API_URL}/notifications`, () => new HttpResponse(null, { status: 500 }))
    );
    renderPage();
    expect(await screen.findByText("Could not load notifications.")).toBeInTheDocument();
  });

  it("lists notifications and marks all read", async () => {
    mock([make("n1"), make("n2")]);
    let markedAll = false;
    server.use(
      http.patch(`${API_URL}/notifications/read-all`, () => {
        markedAll = true;
        return new HttpResponse(null, { status: 204 });
      })
    );
    renderPage();
    expect(await screen.findByText("Title n1")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark all read" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(markedAll).toBe(true));
  });

  it("highlights and focuses the notification from ?notificationId", async () => {
    mock([make("n1"), make("n2")]);
    renderPage("/notifications?notificationId=n2");
    const item = (await screen.findByText("Title n2")).closest("li");
    expect(item).toHaveAttribute("aria-current", "true");
    await waitFor(() => expect(item).toHaveFocus());
    expect(screen.queryByText("This notification is no longer available.")).not.toBeInTheDocument();
  });

  it("shows a non-blocking note when the id is not in the list", async () => {
    mock([make("n1")]);
    renderPage("/notifications?notificationId=gone");
    expect(await screen.findByText("This notification is no longer available.")).toBeInTheDocument();
    expect(screen.getByText("Title n1")).toBeInTheDocument();
  });

  it("goes back to the dashboard when there is no history", async () => {
    mock([]);
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("elsewhere")).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/");
  });

  it("goes back one step when the history has a previous entry", async () => {
    mock([]);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/previous", "/notifications"]} initialIndex={1}>
          <Routes>
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/previous" element={<span>previous page</span>} />
            <Route path="/" element={<span>dashboard page</span>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("previous page")).toBeInTheDocument();
  });

  it("goes back one step when the history has a previous entry", async () => {
    mock([]);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/previous", "/notifications"]} initialIndex={1}>
          <Routes>
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/previous" element={<span>previous page</span>} />
            <Route path="/" element={<span>dashboard page</span>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("previous page")).toBeInTheDocument();
  });

  it("opens a notification target", async () => {
    mock([make("n1", { readAt: "2024-01-02T00:00:00.000Z", metadata: { groupId: "g1" } })]);
    renderPage();
    await userEvent.click(await screen.findByText("Title n1"));
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/groups/g1"));
  });
});
