import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { useHideSettlement } from "../useHideSettlement";

const API_URL = "http://localhost:4000";

function setup() {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } }
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(() => useHideSettlement(), { wrapper }) };
}

describe("useHideSettlement", () => {
  it("hides the settlement and refetches debts but leaves transactions alone", async () => {
    server.use(
      http.delete(`${API_URL}/settlements/sr-1`, () =>
        HttpResponse.json({ debt: {} })
      )
    );
    const { result, queryClient } = setup();
    queryClient.setQueryData(["debts"], {});
    queryClient.setQueryData(["transactions"], {});

    result.current.mutate("sr-1");

    await waitFor(() =>
      expect(queryClient.getQueryState(["debts"])?.isInvalidated).toBe(true)
    );
    expect(queryClient.getQueryState(["transactions"])?.isInvalidated).toBe(
      false
    );
  });

  it("exposes the server message on failure", async () => {
    server.use(
      http.delete(`${API_URL}/settlements/sr-1`, () =>
        HttpResponse.json({ message: "nope" }, { status: 409 })
      )
    );
    const { result } = setup();

    result.current.mutate("sr-1");

    await waitFor(() => expect(result.current.error?.message).toBe("nope"));
  });
});
