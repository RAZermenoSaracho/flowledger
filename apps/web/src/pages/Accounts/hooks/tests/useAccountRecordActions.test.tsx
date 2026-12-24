import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import type { Account } from "../../../../types/accounts.types";
import { useAccountRecordActions } from "../useAccountRecordActions";

const API_URL = "http://localhost:4000";
const account = { id: "acc-1", name: "Checking", isArchived: false } as Account;

function setup() {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(() => useAccountRecordActions(), { wrapper });
}

describe("useAccountRecordActions", () => {
  it("offers Archive or Restore by state, then a destructive Delete", () => {
    const { result } = setup();

    expect(result.current.actionsFor(account).map((a) => a.key)).toEqual([
      "archive",
      "delete"
    ]);
    const archived = result.current.actionsFor({
      ...account,
      isArchived: true
    });
    expect(archived.map((a) => a.key)).toEqual(["restore", "delete"]);
    expect(archived[1]!.variant).toBe("danger");
  });

  it("opens the confirmation instead of deleting", () => {
    const { result } = setup();
    expect(result.current.dialog).toBeNull();

    act(() => result.current.actionsFor(account)[1]!.onClick());

    expect(result.current.dialog).not.toBeNull();
  });

  it("reports a refusal only for the account it happened to", async () => {
    server.use(
      http.post(`${API_URL}/accounts/acc-1/archive`, () =>
        HttpResponse.json({ message: "Nope" }, { status: 409 })
      )
    );
    const { result } = setup();

    act(() => result.current.actionsFor(account)[0]!.onClick());

    await waitFor(() => expect(result.current.errorFor("acc-1")).toBe("Nope"));
    expect(result.current.errorFor("acc-2")).toBeUndefined();
  });
});
