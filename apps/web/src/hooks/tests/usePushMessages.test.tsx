import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProtectedRoute } from "../../layout/ProtectedRoute";
import { server } from "../../tests/mocks/server";
import { usePushMessages } from "../usePushMessages";

const auth = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null }));
vi.mock("../useAuth", () => ({
  useAuth: () => ({ user: auth.user, isInitializing: false, isSessionUnavailable: false })
}));

const original = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");

beforeEach(() => {
  auth.user = { id: "u1" };
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (original) Object.defineProperty(navigator, "serviceWorker", original);
  else delete (navigator as unknown as Record<string, unknown>).serviceWorker;
});

type Pending = { url: string; notificationId: string | null; at?: number };

function setupWorld(pending?: Pending) {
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
  const cacheDelete = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("caches", {
    open: async () => ({
      match: async () =>
        pending ? new Response(JSON.stringify({ at: Date.now(), ...pending })) : undefined,
      delete: cacheDelete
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
  return { queryClient, invalidate, read, cacheDelete, wrapper, send: (data: unknown) => listener({ data } as MessageEvent) };
}

function setup(pending?: Pending) {
  const world = setupWorld(pending);
  const view = renderHook(
    () => {
      usePushMessages();
      return useLocation();
    },
    { wrapper: world.wrapper }
  );
  return { ...world, view };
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

  it("handles a click that arrives as both a message and a stash once", async () => {
    const { view, read, send } = setup({ url: "/debts?debtId=d1", notificationId: "n1" });
    await vi.waitFor(() => expect(view.result.current.pathname).toBe("/debts"));

    send({ type: "flowledger:navigate", url: "/debts?debtId=d1", notificationId: "n1" });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(read).toHaveBeenCalledTimes(1);
  });

  it("ignores a stale stashed target", async () => {
    const { view, read } = setup({ url: "/groups/g1", notificationId: "n2", at: Date.now() - 10 * 60 * 1000 });

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(view.result.current.pathname).toBe("/");
    expect(read).not.toHaveBeenCalled();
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

  it("discards the pending destination when the user signs out", async () => {
    const { view, cacheDelete } = setup();
    cacheDelete.mockClear();

    auth.user = null;
    view.rerender();

    await vi.waitFor(() => expect(cacheDelete).toHaveBeenCalled());
  });

  it("keeps the destination through the login redirect when signed out", async () => {
    auth.user = null;
    const world = setupWorld({ url: "/debts?debtId=d1", notificationId: "n3" });
    function Probe() {
      usePushMessages();
      const location = useLocation();
      return <span data-testid="at">{location.pathname + location.search}</span>;
    }
    const { findByTestId } = render(
      <world.wrapper>
        <Probe />
        <Routes>
          <Route path="/login" element={<p>login</p>} />
          <Route path="/debts" element={<ProtectedRoute>debts</ProtectedRoute>} />
        </Routes>
      </world.wrapper>
    );

    const at = await vi.waitFor(async () => {
      const text = (await findByTestId("at")).textContent ?? "";
      expect(text.startsWith("/login?redirect=")).toBe(true);
      return text;
    });

    expect(decodeURIComponent(at.replace("/login?redirect=", ""))).toBe("/debts?debtId=d1&notificationId=n3");
  });
});
