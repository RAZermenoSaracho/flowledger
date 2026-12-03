import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Notification } from "../../types/notifications.types";
import { NotificationList } from "../NotificationList";

function makeNotification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: "n1",
    userId: "u1",
    type: "shared_expense_added",
    title: "New shared expense",
    message: "Jane split Dinner with you",
    readAt: null,
    metadata: null,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides
  };
}

function setup(props: Partial<ComponentProps<typeof NotificationList>> = {}) {
  const handlers = { onRetry: vi.fn(), onOpen: vi.fn(), onMarkRead: vi.fn() };
  render(
    <NotificationList notifications={[]} isLoading={false} isError={false} isActing={false} {...handlers} {...props} />
  );
  return handlers;
}

describe("NotificationList", () => {
  it("shows the loading state", () => {
    setup({ isLoading: true });
    expect(screen.getByRole("status")).toHaveTextContent("Loading notifications.");
  });

  it("retries on error", async () => {
    const { onRetry } = setup({ isError: true });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("shows the empty text", () => {
    setup();
    expect(screen.getByText("No notifications yet.")).toBeInTheDocument();
  });

  it("renders a list, opens a row and marks one read without opening", async () => {
    const { onOpen, onMarkRead } = setup({ notifications: [makeNotification()] });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: 'Mark "New shared expense" as read' }));
    expect(onMarkRead).toHaveBeenCalledWith("n1");
    expect(onOpen).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText("New shared expense"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("opens a read row from the keyboard", async () => {
    const { onOpen } = setup({ notifications: [makeNotification({ readAt: "2024-01-02T00:00:00.000Z" })] });
    expect(screen.queryByRole("button", { name: 'Mark "New shared expense" as read' })).not.toBeInTheDocument();
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("marks the highlighted row with aria-current and its element id", () => {
    setup({ notifications: [makeNotification(), makeNotification({ id: "n2" })], highlightedId: "n2" });
    const items = screen.getAllByRole("listitem");
    expect(items[1]).toHaveAttribute("aria-current", "true");
    expect(items[1]).toHaveAttribute("id", "notification-n2");
    expect(items[0]).not.toHaveAttribute("aria-current");
  });

  it("labels a full 50-item window as the most recent notifications only", () => {
    const fifty = Array.from({ length: 50 }, (_, i) => makeNotification({ id: `n${i}` }));
    setup({ notifications: fifty });
    expect(screen.getByText("Showing your 50 most recent notifications.")).toBeInTheDocument();
  });

  it("shows no window label below 50 items", () => {
    setup({ notifications: [makeNotification()] });
    expect(screen.queryByText(/most recent notifications/)).not.toBeInTheDocument();
  });
});
