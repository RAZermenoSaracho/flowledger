import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { server } from "../../tests/mocks/server";
import { useOwnTransactionCount } from "../useOwnTransactionCount";

const API_URL = "http://localhost:4000";

function renderCount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useOwnTransactionCount({ field: "groupId", op: "=", value: "group-1" }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  });
}

describe("useOwnTransactionCount", () => {
  it("asks the transaction search for one row and returns its total", async () => {
    let query: unknown;
    server.use(
      http.get(`${API_URL}/transactions`, ({ request }) => {
        query = JSON.parse(new URL(request.url).searchParams.get("query")!);
        return HttpResponse.json({ data: [], meta: { total: 7 } });
      })
    );
    const { result } = renderCount();

    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe(7));
    expect(query).toEqual({
      where: { field: "groupId", op: "=", value: "group-1" },
      pagination: { kind: "range", offset: 0, limit: 1 }
    });
  });

  it("gives no number when the search fails", async () => {
    let asked = false;
    server.use(
      http.get(`${API_URL}/transactions`, () => {
        asked = true;
        return new HttpResponse(null, { status: 500 });
      })
    );
    const { result } = renderCount();

    await waitFor(() => expect(asked).toBe(true));
    expect(result.current).toBeUndefined();
  });
});
