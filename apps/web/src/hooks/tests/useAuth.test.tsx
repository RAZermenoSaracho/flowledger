import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { act } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshAccessToken } from "../../services/api.client";
import { getToken } from "../../services/auth.client";
import { renderWithProviders } from "../../tests/utils/renderWithProviders";
import { server } from "../../tests/mocks/server";
import type { User } from "../../types/users.types";
import { activeTimeZone, setProfileTimeZone } from "../../utils/dateTime";
import { AuthProvider, useAuth } from "../useAuth";

const API_URL = "http://localhost:4000";

const testUser: User = {
  id: "user-1",
  name: "Jane Doe",
  email: "jane@example.com",
  username: "jane",
  identityVisibility: "username_only", nickname: null,
  planType: "free",
  mobileSidebarSide: "left",
  timeZone: "America/Mexico_City",
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z"
};

function Consumer() {
  const [logoutError, setLogoutError] = useState("");
  const { user, isInitializing, isSessionUnavailable, login, register, logout } = useAuth();
  return (
    <div>
      <span data-testid="initializing">{String(isInitializing)}</span>
      <span data-testid="unavailable">{String(isSessionUnavailable)}</span>
      <span data-testid="user-email">{user?.email ?? "none"}</span>
      <button onClick={() => login("jane@example.com", "password123", true)}>Login</button>
      <button onClick={() => register("Jane Doe", "jane@example.com", "password123")}>
        Register
      </button>
      <span data-testid="logout-error">{logoutError}</span>
      <button onClick={() => logout().catch(() => setLogoutError("failed"))}>Logout</button>
    </div>
  );
}

describe("useAuth", () => {
  it("throws when used outside AuthProvider", () => {
    expect(() => render(<Consumer />)).toThrow(
      "useAuth must be used within AuthProvider"
    );
  });

  it("stays signed out when the boot-time refresh has no valid session", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 }))
    );

    renderWithProviders(<Consumer />, { withAuth: true });

    expect(screen.getByTestId("initializing")).toHaveTextContent("true");
    await waitFor(() =>
      expect(screen.getByTestId("initializing")).toHaveTextContent("false")
    );
    expect(screen.getByTestId("user-email")).toHaveTextContent("none");
  });

  it("restores the session from the boot-time refresh when one is valid", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: testUser })
      )
    );

    renderWithProviders(<Consumer />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
  });

  it("uses the profile zone for dates once the session is restored", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: { ...testUser, timeZone: "Pacific/Tongatapu" } })
      )
    );

    renderWithProviders(<Consumer />, { withAuth: true });

    await waitFor(() => expect(activeTimeZone()).toBe("Pacific/Tongatapu"));
    setProfileTimeZone(null);
  });

  it("initializes an empty profile zone from the device once, without touching a set one", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: { ...testUser, timeZone: null } })
      ),
      http.patch(`${API_URL}/users/me`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ user: { ...testUser, timeZone: "UTC" } });
      })
    );

    renderWithProviders(<Consumer />, { withAuth: true });

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      name: "Jane Doe",
      email: "jane@example.com",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
    });
    await waitFor(() => expect(activeTimeZone()).toBe("UTC"));
    expect(bodies).toHaveLength(1);
  });

  it("does not write the profile when a zone is already set", async () => {
    let patched = false;
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: testUser })
      ),
      http.patch(`${API_URL}/users/me`, () => {
        patched = true;
        return HttpResponse.json({ user: testUser });
      })
    );

    renderWithProviders(<Consumer />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
    expect(patched).toBe(false);
  });

  it("removes a legacy stored token on mount and still restores the session", async () => {
    localStorage.setItem("flowledger.token", "legacy");
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: testUser })
      )
    );

    renderWithProviders(<Consumer />, { withAuth: true });

    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
    expect(localStorage.getItem("flowledger.token")).toBeNull();
  });

  it("never writes the access token to browser storage on restore or login", async () => {
    localStorage.clear();
    sessionStorage.clear();
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: testUser })
      ),
      http.post(`${API_URL}/auth/login`, () =>
        HttpResponse.json({ token: "login-token", user: testUser })
      )
    );
    const user = userEvent.setup();

    renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
    await user.click(screen.getByRole("button", { name: "Login" }));
    await waitFor(() => expect(getToken()).toBe("login-token"));

    const stored = [localStorage, sessionStorage]
      .flatMap((storage) =>
        Array.from({ length: storage.length }, (_, i) => storage.getItem(storage.key(i)!))
      )
      .join("|");
    expect(stored).not.toContain("refreshed-token");
    expect(stored).not.toContain("login-token");
  });

  it("login sets the user from the login response", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 })),
      http.post(`${API_URL}/auth/login`, () =>
        HttpResponse.json({ token: "login-token", user: testUser })
      )
    );
    const user = userEvent.setup();

    renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("initializing")).toHaveTextContent("false")
    );
    await user.click(screen.getByRole("button", { name: "Login" }));

    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
  });

  it("register sets the user from the register response", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 })),
      http.post(`${API_URL}/auth/register`, () =>
        HttpResponse.json({ token: "register-token", user: testUser })
      )
    );
    const user = userEvent.setup();

    renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("initializing")).toHaveTextContent("false")
    );
    await user.click(screen.getByRole("button", { name: "Register" }));

    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
  });

  it("logout clears the user", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: testUser })
      ),
      http.post(`${API_URL}/auth/logout`, () => new HttpResponse(null, { status: 204 }))
    );
    const user = userEvent.setup();

    renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );

    await user.click(screen.getByRole("button", { name: "Logout" }));

    await waitFor(() => expect(screen.getByTestId("user-email")).toHaveTextContent("none"));
  });

  it("keeps the user and token when logout fails, then clears them when a retry succeeds", async () => {
    let fail = true;
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: testUser })
      ),
      http.post(`${API_URL}/auth/logout`, () =>
        fail ? new HttpResponse(null, { status: 500 }) : new HttpResponse(null, { status: 204 })
      )
    );
    const user = userEvent.setup();
    renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );

    await user.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => expect(screen.getByTestId("logout-error")).toHaveTextContent("failed"));
    expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com");
    expect(getToken()).toBe("refreshed-token");

    fail = false;
    await user.click(screen.getByRole("button", { name: "Logout" }));
    await waitFor(() => expect(screen.getByTestId("user-email")).toHaveTextContent("none"));
    expect(getToken()).toBeNull();
  });

  it("clears the query cache on login, so a prior session's data can't linger", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 })),
      http.post(`${API_URL}/auth/login`, () =>
        HttpResponse.json({ token: "login-token", user: testUser })
      )
    );
    const user = userEvent.setup();

    const { queryClient } = renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("initializing")).toHaveTextContent("false")
    );
    queryClient.setQueryData(["prior-session-data"], "sensitive");

    await user.click(screen.getByRole("button", { name: "Login" }));

    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
    expect(queryClient.getQueryData(["prior-session-data"])).toBeUndefined();
  });

  it("clears the query cache on register", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 })),
      http.post(`${API_URL}/auth/register`, () =>
        HttpResponse.json({ token: "register-token", user: testUser })
      )
    );
    const user = userEvent.setup();

    const { queryClient } = renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("initializing")).toHaveTextContent("false")
    );
    queryClient.setQueryData(["prior-session-data"], "sensitive");

    await user.click(screen.getByRole("button", { name: "Register" }));

    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
    expect(queryClient.getQueryData(["prior-session-data"])).toBeUndefined();
  });

  it("clears the query cache on logout, so the next login on this tab can't see it", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: testUser })
      ),
      http.post(`${API_URL}/auth/logout`, () => new HttpResponse(null, { status: 204 }))
    );
    const user = userEvent.setup();

    const { queryClient } = renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
    queryClient.setQueryData(["current-session-data"], "sensitive");

    await user.click(screen.getByRole("button", { name: "Logout" }));

    await waitFor(() => expect(screen.getByTestId("user-email")).toHaveTextContent("none"));
    expect(queryClient.getQueryData(["current-session-data"])).toBeUndefined();
  });

  it("signs the user out and clears the query cache when a mid-session refresh is exhausted", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "refreshed-token", user: testUser })
      )
    );

    const { queryClient } = renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
    queryClient.setQueryData(["current-session-data"], "sensitive");

    // Simulate the refresh cookie becoming invalid mid-session (naturally
    // expired, or rotated away by a login/logout elsewhere) — this is the
    // same `refreshAccessToken()` that `apiRequest`'s own 401 retry calls,
    // exercised directly here since that retry orchestration is unchanged.
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 }))
    );
    await refreshAccessToken();

    await waitFor(() => expect(screen.getByTestId("user-email")).toHaveTextContent("none"));
    expect(queryClient.getQueryData(["current-session-data"])).toBeUndefined();
    expect(getToken()).toBeNull();
  });
});

describe("session availability", () => {
  afterEach(() => vi.useRealTimers());

  it("stays unavailable after a 502, then restores the user on the 5s retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => {
        calls += 1;
        return calls === 1
          ? new HttpResponse(null, { status: 502 })
          : HttpResponse.json({ token: "tok", user: testUser });
      })
    );

    renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() => expect(screen.getByTestId("unavailable")).toHaveTextContent("true"));
    expect(screen.getByTestId("initializing")).toHaveTextContent("false");
    expect(screen.getByTestId("user-email")).toHaveTextContent("none");

    await act(() => vi.advanceTimersByTimeAsync(5000));

    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );
    expect(screen.getByTestId("unavailable")).toHaveTextContent("false");
    expect(calls).toBe(2);
  });

  it("treats a 401 as signed out, not unavailable", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 }))
    );

    renderWithProviders(<Consumer />, { withAuth: true });

    await waitFor(() => expect(screen.getByTestId("initializing")).toHaveTextContent("false"));
    expect(screen.getByTestId("user-email")).toHaveTextContent("none");
    expect(screen.getByTestId("unavailable")).toHaveTextContent("false");
  });

  it("clears the retry timer on unmount so no further request is made", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => {
        calls += 1;
        return new HttpResponse(null, { status: 502 });
      })
    );

    const { unmount } = renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() => expect(screen.getByTestId("unavailable")).toHaveTextContent("true"));
    unmount();

    await vi.advanceTimersByTimeAsync(20000);
    expect(calls).toBe(1);
  });

  it("keeps the user signed in when a mid-session refresh gets a 502", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () =>
        HttpResponse.json({ token: "tok", user: testUser })
      )
    );

    renderWithProviders(<Consumer />, { withAuth: true });
    await waitFor(() =>
      expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com")
    );

    server.use(
      http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 502 }))
    );
    expect(await refreshAccessToken()).toBe(false);

    expect(screen.getByTestId("user-email")).toHaveTextContent("jane@example.com");
    expect(getToken()).toBe("tok");
  });
});

describe("AuthProvider export", () => {
  it("is usable directly (not just through renderWithProviders)", async () => {
    server.use(
      http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 }))
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
    });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Consumer />
        </AuthProvider>
      </QueryClientProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("initializing")).toHaveTextContent("false")
    );
  });
});
