import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { useWithdrawSettlement } from "../useWithdrawSettlement";

describe("useWithdrawSettlement", () => {
  it.each([200, 409])("refreshes debts and notifications after a %s answer", async (status) => {
    server.use(http.post("http://localhost:4000/settlements/sr-1/withdraw", () => HttpResponse.json({ message: "answer" }, { status })));
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    client.setQueryData(["debts"], {});
    client.setQueryData(["notifications"], {});
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useWithdrawSettlement(), { wrapper });

    await act(() => result.current.mutateAsync("sr-1").catch(() => undefined));

    expect(client.getQueryState(["debts"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["notifications"])?.isInvalidated).toBe(true);
  });
});
