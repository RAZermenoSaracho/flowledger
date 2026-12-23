import { QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { API_URL, baseUser } from "../../tests/profileFixtures";
import { usePasswordChange } from "../usePasswordChange";
import { hookWrapper } from "./hookWrapper";

const submitEvent = { preventDefault() {} } as never;

describe("usePasswordChange", () => {
  it("sets a message and clears the fields on success", async () => {
    server.use(
      http.patch(`${API_URL}/auth/password`, () => HttpResponse.json({ user: baseUser }))
    );
    const { result } = renderHook(() => usePasswordChange(), { wrapper: hookWrapper });
    act(() => result.current.setCurrentPassword("old"));
    await act(() => result.current.submit(submitEvent));
    await waitFor(() => expect(result.current.message).toBe("Password updated"));
    expect(result.current.currentPassword).toBe("");
  });

  it("invalidates both credential lists after revocation", async () => {
    server.use(http.patch(`${API_URL}/auth/password`, () => new HttpResponse(null, { status: 204 })));
    const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const { result } = renderHook(() => usePasswordChange(), { wrapper: hookWrapper });
    act(() => result.current.setRevokeAccess(true));
    await act(() => result.current.submit(submitEvent));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["api-keys"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["oauth-grants"] });
    invalidate.mockRestore();
  });

  it("exposes the server error on failure", async () => {
    server.use(
      http.patch(`${API_URL}/auth/password`, () =>
        HttpResponse.json({ message: "Current password is incorrect" }, { status: 401 })
      )
    );
    const { result } = renderHook(() => usePasswordChange(), { wrapper: hookWrapper });
    await act(() => result.current.submit(submitEvent));
    expect(result.current.error).toBe("Current password is incorrect");
  });
});
