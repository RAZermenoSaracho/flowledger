import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import type { Group } from "../../../../types/groups.types";
import { useGroupManagement } from "../useGroupManagement";
import { useGroupRecordActions } from "../useGroupRecordActions";

const API_URL = "http://localhost:4000";
const group = {
  id: "group-1",
  name: "Roommates",
  isArchived: false,
  members: [{ userId: "admin", role: "admin" }]
} as Group;

function setup(currentUserId: string) {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(
    () =>
      useGroupRecordActions({
        management: useGroupManagement({ selectedGroupId: null }),
        currentUserId
      }),
    { wrapper }
  );
}

describe("useGroupRecordActions", () => {
  it("gives admins state actions, Delete and Leave, and members only Leave", () => {
    const admin = setup("admin").result.current;
    expect(admin.actionsFor(group).map((a) => a.key)).toEqual([
      "archive",
      "delete",
      "leave"
    ]);
    expect(
      admin.actionsFor({ ...group, isArchived: true }).map((a) => a.key)
    ).toEqual(["restore", "delete", "leave"]);
    expect(
      setup("someone")
        .result.current.actionsFor(group)
        .map((a) => a.key)
    ).toEqual(["leave"]);
  });

  it("reports a refusal only for the group it happened to", async () => {
    server.use(
      http.post(`${API_URL}/groups/group-1/archive`, () =>
        HttpResponse.json({ message: "Nope" }, { status: 409 })
      )
    );
    const { result } = setup("admin");

    act(() => result.current.actionsFor(group)[0]!.onClick());

    await waitFor(() =>
      expect(result.current.errorFor("group-1")).toBe("Nope")
    );
    expect(result.current.errorFor("group-2")).toBeUndefined();
  });
});
