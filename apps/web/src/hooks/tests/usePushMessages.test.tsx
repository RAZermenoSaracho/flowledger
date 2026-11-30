import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePushMessages } from "../usePushMessages";

const original = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");

afterEach(() => {
  if (original) Object.defineProperty(navigator, "serviceWorker", original);
  else delete (navigator as unknown as Record<string, unknown>).serviceWorker;
});

function setup() {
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
  return { view, invalidate, send: (data: unknown) => listener({ data } as MessageEvent) };
}

describe("usePushMessages", () => {
  it("refreshes notifications when a push arrives while focused", () => {
    const { invalidate, send } = setup();

    send({ type: "flowledger:push" });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["notifications"] });
  });

  it("navigates to a relative target and ignores unsafe ones", async () => {
    const { view, send } = setup();

    send({ type: "flowledger:navigate", url: "//evil.example" });
    send({ type: "flowledger:navigate", url: "https://evil.example" });
    expect(view.result.current.pathname).toBe("/");

    send({ type: "flowledger:navigate", url: "/debts" });
    await vi.waitFor(() => expect(view.result.current.pathname).toBe("/debts"));
  });
});
