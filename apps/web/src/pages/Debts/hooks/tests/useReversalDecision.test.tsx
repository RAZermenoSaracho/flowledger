import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { useReversalDecision } from "../useReversalDecision";

function setup(onFeedback = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } }
  });
  for (const key of [
    "debts",
    "shared-expenses",
    "notifications",
    "transactions",
    "accounts"
  ])
    client.setQueryData([key], {});
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return {
    client,
    onFeedback,
    ...renderHook(() => useReversalDecision(onFeedback), { wrapper })
  };
}

describe("useReversalDecision", () => {
  it("approves with the displayed version and refreshes ledger and settlement caches", async () => {
    let body: unknown;
    server.use(
      http.post(
        "http://localhost:4000/settlement-reversals/rev/approve",
        async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({
            reversal: { settlementRequestId: "sr 1" },
            debt: {},
            message: "Your transaction was removed"
          });
        }
      )
    );
    const { result, client, onFeedback } = setup();
    await act(() =>
      result.current.approve.mutateAsync({
        id: "rev",
        removeMyTransaction: true,
        ownTransactionUpdatedAt: "2026-01-02T12:00:00Z"
      })
    );
    expect(body).toEqual({
      removeMyTransaction: true,
      ownTransactionUpdatedAt: "2026-01-02T12:00:00Z"
    });
    expect(onFeedback).toHaveBeenCalledWith({
      kind: "success",
      message: "Your transaction was removed",
      link: {
        to: "/debts?tab=settled&settlementId=sr%201",
        label: "View the reversed settlement in Settled History"
      }
    });
    for (const key of [
      "debts",
      "shared-expenses",
      "notifications",
      "transactions",
      "accounts"
    ])
      expect(client.getQueryState([key])?.isInvalidated).toBe(true);
  });

  it.each(["reject", "cancel"] as const)(
    "%s refreshes history without invalidating ledger caches",
    async (action) => {
      server.use(
        http.post(
          `http://localhost:4000/settlement-reversals/rev/${action}`,
          () => HttpResponse.json({ reversal: {} })
        )
      );
      const { result, client } = setup();
      await act(() => result.current[action].mutateAsync("rev"));
      for (const key of ["debts", "shared-expenses", "notifications"])
        expect(client.getQueryState([key])?.isInvalidated).toBe(true);
      for (const key of ["transactions", "accounts"])
        expect(client.getQueryState([key])?.isInvalidated).toBe(false);
    }
  );

  it("reports a 409 as already processed and still refreshes the lists", async () => {
    server.use(
      http.post("http://localhost:4000/settlement-reversals/rev/approve", () =>
        HttpResponse.json({ message: "Already cancelled" }, { status: 409 })
      )
    );
    const { result, client, onFeedback } = setup();
    act(() =>
      result.current.approve.mutate({ id: "rev", removeMyTransaction: false })
    );
    await waitFor(() =>
      expect(onFeedback).toHaveBeenCalledWith({
        kind: "error",
        message:
          "This request was already processed — the list has been refreshed."
      })
    );
    await waitFor(() =>
      expect(client.getQueryState(["debts"])?.isInvalidated).toBe(true)
    );
  });

  it("reports other failures with the server message", async () => {
    server.use(
      http.post("http://localhost:4000/settlement-reversals/rev/reject", () =>
        HttpResponse.json({ message: "Boom" }, { status: 500 })
      )
    );
    const { result, onFeedback } = setup();
    act(() => result.current.reject.mutate("rev"));
    await waitFor(() =>
      expect(onFeedback).toHaveBeenCalledWith({ kind: "error", message: "Boom" })
    );
  });
});
