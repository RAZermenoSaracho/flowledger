import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { useRequestReversal } from "../useRequestReversal";

function setup() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } }
  });
  for (const key of [
    "debts",
    "shared-expenses",
    "notifications",
    "transactions"
  ])
    client.setQueryData([key], {});
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useRequestReversal(), { wrapper }) };
}

describe("useRequestReversal", () => {
  it("sends consent and refreshes settlement projections without invalidating transactions", async () => {
    let body: unknown;
    server.use(
      http.post(
        "http://localhost:4000/settlements/sr-1/reversal",
        async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({ reversal: {} });
        }
      )
    );
    const { client, result } = setup();
    await act(() =>
      result.current.mutateAsync({ id: "sr-1", removeMyTransaction: false })
    );
    expect(body).toEqual({ removeMyTransaction: false });
    for (const key of ["debts", "shared-expenses", "notifications"])
      expect(client.getQueryState([key])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["transactions"])?.isInvalidated).toBe(false);
  });

  it("exposes server conflicts", async () => {
    server.use(
      http.post("http://localhost:4000/settlements/sr-1/reversal", () =>
        HttpResponse.json({ message: "Already pending" }, { status: 409 })
      )
    );
    const { result } = setup();
    act(() =>
      result.current.mutate({ id: "sr-1", removeMyTransaction: false })
    );
    await waitFor(() =>
      expect(result.current.error?.message).toBe("Already pending")
    );
  });
});
