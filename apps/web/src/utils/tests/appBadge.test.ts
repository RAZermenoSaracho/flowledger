import { afterEach, describe, expect, it, vi } from "vitest";
import { syncAppBadge } from "../appBadge";

const nav = navigator as unknown as Record<string, unknown>;

afterEach(() => {
  delete nav.setAppBadge;
  delete nav.clearAppBadge;
});

describe("syncAppBadge", () => {
  it("sets the badge to a positive unread count", async () => {
    nav.setAppBadge = vi.fn().mockResolvedValue(undefined);
    nav.clearAppBadge = vi.fn().mockResolvedValue(undefined);

    await syncAppBadge(4);

    expect(nav.setAppBadge).toHaveBeenCalledWith(4);
    expect(nav.clearAppBadge).not.toHaveBeenCalled();
  });

  it("clears the badge at zero", async () => {
    nav.setAppBadge = vi.fn();
    nav.clearAppBadge = vi.fn().mockResolvedValue(undefined);

    await syncAppBadge(0);

    expect(nav.clearAppBadge).toHaveBeenCalled();
    expect(nav.setAppBadge).not.toHaveBeenCalled();
  });

  it("does nothing where the Badging API is unsupported", async () => {
    await expect(syncAppBadge(3)).resolves.toBeUndefined();
  });

  it("swallows Badging API errors", async () => {
    nav.setAppBadge = vi.fn().mockRejectedValue(new Error("denied"));

    await expect(syncAppBadge(3)).resolves.toBeUndefined();
  });
});
