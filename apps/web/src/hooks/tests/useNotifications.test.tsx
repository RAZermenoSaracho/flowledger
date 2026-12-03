import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../tests/mocks/server";
import type { Notification } from "../../types/notifications.types";
import { useNotifications } from "../useNotifications";

const API_URL = "http://localhost:4000";
const notification: Notification = {
  id: "n1", userId: "u", type: "group_member_added", title: "T", message: "M", readAt: null,
  metadata: null, createdAt: "2024-01-01T00:00:00.000Z", updatedAt: "2024-01-01T00:00:00.000Z"
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe("useNotifications", () => {
  it("skips the list while disabled and opens a notification by marking it read then navigating", async () => {
    let listed = false;
    let marked = false;
    server.use(
      http.get(`${API_URL}/notifications/unread-count`, () => HttpResponse.json({ count: 1 })),
      http.get(`${API_URL}/notifications`, () => {
        listed = true;
        return HttpResponse.json({ notifications: [notification] });
      }),
      http.patch(`${API_URL}/notifications/n1/read`, () => {
        marked = true;
        return HttpResponse.json({ notification });
      })
    );
    const onNavigated = vi.fn();
    const { result } = renderHook(() => useNotifications({ enabled: false, onNavigated }), { wrapper });
    await waitFor(() => expect(result.current.unreadCount).toBe(1));
    expect(listed).toBe(false);

    await act(() => result.current.openNotification(notification));
    expect(marked).toBe(true);
    expect(onNavigated).toHaveBeenCalled();
  });
});
