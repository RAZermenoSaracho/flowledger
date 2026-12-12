import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { notificationModelHandlers } from "../../../../tests/mocks/handlers";
import { server } from "../../../../tests/mocks/server";
import { useBindingOptions } from "../useBindingOptions";

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: new QueryClient() }, children);

describe("useBindingOptions", () => {
  it("returns archived records flagged instead of filtering them out", async () => {
    server.use(...notificationModelHandlers());
    const { result } = renderHook(() => useBindingOptions(), { wrapper });
    await waitFor(() => expect(result.current.account).toHaveLength(2));
    expect(result.current.account).toEqual([
      { id: "acc-1", name: "Plata card", isArchived: false },
      { id: "acc-2", name: "Old", isArchived: true }
    ]);
    expect(result.current.category).toEqual([{ id: "cat-1", name: "General", isArchived: false }]);
    expect(result.current.group).toEqual([]);
  });
});
