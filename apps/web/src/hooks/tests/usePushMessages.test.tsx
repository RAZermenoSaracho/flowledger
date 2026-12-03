import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../../tests/mocks/server";
import { usePushMessages } from "../usePushMessages";

const auth = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null }));
vi.mock("../useAuth", () => ({ useAuth: () => ({ user: auth.user }) }));

const original = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");

beforeEach(() => {
  auth.user = { id: "u1" };
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (original) Object.defineProperty(navigator, "serviceWorker", original);
  else delete (navigator as unknown as Record<string, unknown>).serviceWorker;
});

function setup(pending?: { url: string; notificationId: string | null }) {
  let listener: (event: MessageEvent) => void = () => {};
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      addEventListener: (_: string, fn: typeof listener) => {
        listener = fn;
      },
      removeEventListener: vi.fn()
    }
  });
  vi.stubGlobal("caches", {
    open: async () => ({
      match: async () => (pending ? new Response(JSON.stringify({ ...pending, at: Date.now() })) : undefined),
      delete: async () => true
    })
  });
  const read = vi.fn();
  server.use(
    http.patch("*/notifications/:id/read", ({ params }) => {
      read(params.id);
      return HttpResponse.json({ notification: {} });
    })
  );
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  const view = renderHook(
    () => {
      usePushMessages();
      return useLocation();
    },
    { wrapper }
  );
  return { view, invalidate, read, send: (data: unknown) => listener({ data } as MessageEvent) };
}

describe("usePushMessages", () => {
  it("refreshes notifications when a push arrives while focused", () => {
    const { invalidate, send } = setup();

    send({ type: "flowledger:push" });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["notifications"] });
  });

  it("navigates to a relative target and falls back to the notification page for unsafe ones", async () => {
    const { view, send } = setup();

    send({ type: "flowledger:navigate", url: "https://evil.example", notificationId: "n1" });
    await vi.waitFor(() => expect(view.result.current.pathname).toBe("/notifications"));
    expect(view.result.current.search).toBe("?notificationId=n1");

    send({ type: "flowledger:navigate", url: "/debts" });
    await vi.waitFor(() => expect(view.result.current.pathname).toBe("/debts"));
  });

  it("marks the clicked notification read when signed in", async () => {
    const { read, send } = setup();

    send({ type: "flowledger:navigate", url: "/debts", notificationId: "n1" });

    await vi.waitFor(() => expect(read).toHaveBeenCalledWith("n1"));
  });

  it("applies a target stashed by the service worker on cold start", async () => {
    const { view, read } = setup({ url: "/groups/g1", notificationId: "n2" });

    await vi.waitFor(() => expect(view.result.current.pathname).toBe("/groups/g1"));
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith("n2"));
  });

  it("navigates before auth restores and marks read only once a user exists", async () => {
    auth.user = null;
    const { view, read } = setup({ url: "/debts?debtId=d1", notificationId: "n3" });

    await vi.waitFor(() => expect(view.result.current.pathname).toBe("/debts"));
    expect(read).not.toHaveBeenCalled();

    auth.user = { id: "u1" };
    view.rerender();

    await vi.waitFor(() => expect(read).toHaveBeenCalledWith("n3"));
  });
});
