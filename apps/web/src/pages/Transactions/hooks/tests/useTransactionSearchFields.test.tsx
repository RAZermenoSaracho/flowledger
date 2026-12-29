import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { useTransactionSearchFields } from "../useTransactionSearchFields";

const API = "http://localhost:4000";

describe("useTransactionSearchFields", () => {
  it("offers the currency of an own account even when it is not in the currency list", async () => {
    server.use(
      http.get(`${API}/accounts`, () => HttpResponse.json({ accounts: [{ id: "a1", name: "Old", currency: "XMR" }] })),
      http.get(`${API}/categories`, () => HttpResponse.json({ categories: [] })),
      http.get(`${API}/groups`, () => HttpResponse.json({ groups: [] })),
      http.get(`${API}/currencies`, () =>
        HttpResponse.json({ fiat: [{ code: "USD", name: "Dollar" }], crypto: [], currencies: [] })
      )
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useTransactionSearchFields(), { wrapper });

    await waitFor(() => expect(JSON.stringify(result.current)).toContain('"XMR"'));
    expect(JSON.stringify(result.current)).toContain('"USD"');
  });
});
