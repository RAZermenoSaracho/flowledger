import { afterEach, describe, expect, it, vi } from "vitest";
import { clearPendingNavigation, consumePendingNavigation, resolvePushDestination } from "../pushNavigation";

describe("resolvePushDestination", () => {
  it("keeps a safe record url and carries the notification id", () => {
    expect(resolvePushDestination("/debts?debtId=1", "n1")).toEqual({ url: "/debts?debtId=1&notificationId=n1", notificationId: "n1" });
    expect(resolvePushDestination("/groups/g1", "n1").url).toBe("/groups/g1?notificationId=n1");
    expect(resolvePushDestination("/groups?notificationId=n1", "n1").url).toBe("/groups?notificationId=n1");
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil", "", undefined, 5])("falls back to the notification page for %s", (url) => {
    expect(resolvePushDestination(url, "n1").url).toBe("/notifications?notificationId=n1");
  });

  it("keeps a hash fragment and overwrites a different notification id", () => {
    expect(resolvePushDestination("/debts?tab=x#row", "n1").url).toBe("/debts?tab=x&notificationId=n1#row");
    expect(resolvePushDestination("/debts?notificationId=old", "n1").url).toBe("/debts?notificationId=n1");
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

  it("lets concurrent callers share one claim", async () => {
    let matches = 0;
    vi.stubGlobal("caches", {
      open: async () => ({
        match: async () => {
          matches += 1;
          return new Response(JSON.stringify({ url: "/groups", notificationId: "n1", at: 1000 }));
        },
        delete: async () => true
      })
    });

    const [a, b] = await Promise.all([consumePendingNavigation(2000), consumePendingNavigation(2000)]);

    expect(a).toEqual(b);
    expect(matches).toBe(1);
  });

  it("clears the stash", async () => {
    const del = stubCache(null);

    await clearPendingNavigation();

    expect(del).toHaveBeenCalled();
  });

  it("returns null with nothing stashed or no Cache API", async () => {
    stubCache(null);
    expect(await consumePendingNavigation()).toBeNull();
    vi.stubGlobal("caches", undefined);
    expect(await consumePendingNavigation()).toBeNull();
  });
});
