import { afterEach, describe, expect, it, vi } from "vitest";
import { consumePendingNavigation, resolvePushDestination } from "../pushNavigation";

describe("resolvePushDestination", () => {
  it("keeps a safe record url and carries the notification id", () => {
    expect(resolvePushDestination("/debts?debtId=1", "n1")).toEqual({ url: "/debts?debtId=1&notificationId=n1", notificationId: "n1" });
    expect(resolvePushDestination("/groups/g1", "n1").url).toBe("/groups/g1?notificationId=n1");
    expect(resolvePushDestination("/groups?notificationId=n1", "n1").url).toBe("/groups?notificationId=n1");
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil", "", undefined, 5])("falls back to the notification page for %s", (url) => {
    expect(resolvePushDestination(url, "n1").url).toBe("/notifications?notificationId=n1");
  });

  it("falls back to the root without an id", () => {
    expect(resolvePushDestination("//x", undefined)).toEqual({ url: "/", notificationId: null });
  });
});

describe("consumePendingNavigation", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubCache(stored: unknown) {
    const del = vi.fn();
    vi.stubGlobal("caches", {
      open: async () => ({ match: async () => (stored ? new Response(JSON.stringify(stored)) : undefined), delete: del })
    });
    return del;
  }

  it("returns and clears a fresh target", async () => {
    const del = stubCache({ url: "/groups", notificationId: "n1", at: 1000 });

    expect(await consumePendingNavigation(2000)).toEqual({ url: "/groups?notificationId=n1", notificationId: "n1" });
    expect(del).toHaveBeenCalled();
  });

  it("ignores an expired target", async () => {
    stubCache({ url: "/groups", notificationId: "n1", at: 1000 });

    expect(await consumePendingNavigation(1000 + 3 * 60 * 1000)).toBeNull();
  });

  it("returns null with nothing stashed or no Cache API", async () => {
    stubCache(null);
    expect(await consumePendingNavigation()).toBeNull();
    vi.stubGlobal("caches", undefined);
    expect(await consumePendingNavigation()).toBeNull();
  });
});
