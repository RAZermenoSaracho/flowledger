import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { server } from "../../tests/mocks/server";
import { tokenStore } from "../api.client";
import {
  clearLegacyStoredToken,
  completeGoogleLink,
  getGoogleLinkStatus,
  googleOAuthUrl,
  login,
  logout,
  refreshSession,
  startGoogleLink
} from "../auth.client";

const API = "http://localhost:4000";
const session = { token: "tok", user: { id: "u1" } };

describe("refreshSession", () => {
  it("returns the session on 200", async () => {
    server.use(http.post(`${API}/auth/refresh`, () => HttpResponse.json(session)));
    expect(await refreshSession()).toEqual(session);
  });

  it("returns null on 401", async () => {
    server.use(http.post(`${API}/auth/refresh`, () => new HttpResponse(null, { status: 401 })));
    expect(await refreshSession()).toBeNull();
  });

  it("throws on 502", async () => {
    server.use(http.post(`${API}/auth/refresh`, () => new HttpResponse(null, { status: 502 })));
    await expect(refreshSession()).rejects.toMatchObject({ status: 502 });
  });

  it("throws on a network error", async () => {
    server.use(http.post(`${API}/auth/refresh`, () => HttpResponse.error()));
    await expect(refreshSession()).rejects.toThrow();
  });
});

describe("login", () => {
  it.each([true, false])("sends keepLoggedIn=%s", async (keepLoggedIn) => {
    let body: unknown;
    server.use(
      http.post(`${API}/auth/login`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(session);
      })
    );
    await login("a@b.c", "pw", keepLoggedIn);
    expect(body).toEqual({ email: "a@b.c", password: "pw", keepLoggedIn });
  });
});

describe("googleOAuthUrl", () => {
  it.each([true, false])("includes keepLoggedIn=%s", (keepLoggedIn) => {
    expect(googleOAuthUrl("/x", keepLoggedIn)).toBe(
      `${API}/auth/google?redirect=%2Fx&keepLoggedIn=${keepLoggedIn}`
    );
  });
});

describe("logout with a push endpoint", () => {
  it("sends this device's push endpoint in the request body", async () => {
    let body: unknown;
    server.use(
      http.post(`${API}/auth/logout`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      })
    );

    await logout("https://fcm.googleapis.com/fcm/send/a");

    expect(body).toEqual({ pushEndpoint: "https://fcm.googleapis.com/fcm/send/a" });
  });
});

describe("logout", () => {
  it("clears the token on success", async () => {
    tokenStore.set("tok");
    server.use(http.post(`${API}/auth/logout`, () => new HttpResponse(null, { status: 204 })));
    await logout();
    expect(tokenStore.get()).toBeNull();
  });

  it("keeps the token and throws on a 500 or network error", async () => {
    tokenStore.set("tok");
    server.use(http.post(`${API}/auth/logout`, () => new HttpResponse(null, { status: 500 })));
    await expect(logout()).rejects.toMatchObject({ status: 500 });
    server.use(http.post(`${API}/auth/logout`, () => HttpResponse.error()));
    await expect(logout()).rejects.toThrow();
    expect(tokenStore.get()).toBe("tok");
    tokenStore.clear();
  });
});

describe("Google link", () => {
  it("starts the link with a POST and returns the consent url", async () => {
    server.use(http.post(`${API}/auth/google/link`, () => HttpResponse.json({ url: "https://g.example/consent" })));
    expect(await startGoogleLink()).toEqual({ url: "https://g.example/consent" });
  });

  it("completes the pending link with a POST and returns the result", async () => {
    server.use(
      http.post(`${API}/auth/google/link/complete`, () => HttpResponse.json({ result: "conflict" }))
    );
    expect(await completeGoogleLink()).toEqual({ result: "conflict" });
  });

  it("reads the connected status", async () => {
    server.use(http.get(`${API}/auth/google/link`, () => HttpResponse.json({ connected: true })));
    expect(await getGoogleLinkStatus()).toEqual({ connected: true });
  });
});

describe("clearLegacyStoredToken", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("removes the legacy stored token and leaves other keys", () => {
    localStorage.setItem("flowledger.token", "legacy");
    localStorage.setItem("flowledger.theme", "dark");

    clearLegacyStoredToken();

    expect(localStorage.getItem("flowledger.token")).toBeNull();
    expect(localStorage.getItem("flowledger.theme")).toBe("dark");
  });

  it("doesn't throw when storage access is blocked", () => {
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(() => clearLegacyStoredToken()).not.toThrow();
  });
});
