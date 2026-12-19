import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/delete.service.js", () => ({ deleteAbandonedGrants: vi.fn() }));

const { deleteAbandonedGrants } = await import("../services/delete.service.js");
const { startOAuthGrantCleanupScheduler } = await import("../oauthGrantCleanupScheduler.js");

afterEach(() => vi.useRealTimers());

describe("startOAuthGrantCleanupScheduler", () => {
  it("cleans up hourly until stopped", () => {
    vi.useFakeTimers();
    vi.mocked(deleteAbandonedGrants).mockResolvedValue(0);

    const stop = startOAuthGrantCleanupScheduler();
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(deleteAbandonedGrants).toHaveBeenCalledTimes(1);

    stop();
    vi.advanceTimersByTime(3 * 60 * 60 * 1000);
    expect(deleteAbandonedGrants).toHaveBeenCalledTimes(1);
  });

  it("skips a tick while the previous cleanup is still running", () => {
    vi.useFakeTimers();
    vi.mocked(deleteAbandonedGrants).mockClear();
    vi.mocked(deleteAbandonedGrants).mockReturnValue(new Promise(() => {}));

    const stop = startOAuthGrantCleanupScheduler();
    vi.advanceTimersByTime(2 * 60 * 60 * 1000);
    stop();

    expect(deleteAbandonedGrants).toHaveBeenCalledTimes(1);
  });

  it("logs a sanitized summary without the error message when a tick fails", async () => {
    vi.useFakeTimers();
    vi.mocked(deleteAbandonedGrants).mockRejectedValue(new Error("secret user@x.io"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    const stop = startOAuthGrantCleanupScheduler();
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    stop();

    expect(JSON.stringify(spy.mock.calls)).not.toContain("secret");
    expect(spy).toHaveBeenCalledWith("OAuth grant cleanup failed", expect.objectContaining({ name: "Error" }));
  });
});
