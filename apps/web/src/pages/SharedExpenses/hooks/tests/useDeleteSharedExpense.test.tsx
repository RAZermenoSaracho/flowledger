import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { useDeleteSharedExpense } from "../useDeleteSharedExpense";

const API_URL = "http://localhost:4000";

function setup() {
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(() => useDeleteSharedExpense(), { wrapper }) };
}

describe("useDeleteSharedExpense", () => {
  it("deletes the shared expense and refetches debts and shared expenses but leaves transactions alone", async () => {
    server.use(http.delete(`${API_URL}/shared-expenses/se-1`, () => new HttpResponse(null, { status: 204 })));
    const { result, queryClient } = setup();
    queryClient.setQueryData(["debts"], {});
    queryClient.setQueryData(["transactions"], {});

    result.current.mutate({ id: "se-1" });

    await waitFor(() => expect(queryClient.getQueryState(["debts"])?.isInvalidated).toBe(true));
    expect(queryClient.getQueryState(["transactions"])?.isInvalidated).toBe(false);
  });

  it("exposes the server message on failure", async () => {
    server.use(http.delete(`${API_URL}/shared-expenses/se-1`, () => HttpResponse.json({ message: "nope" }, { status: 409 })));
    const { result } = setup();

    result.current.mutate({ id: "se-1" });

    await waitFor(() => expect(result.current.error?.message).toBe("nope"));
  });
});
