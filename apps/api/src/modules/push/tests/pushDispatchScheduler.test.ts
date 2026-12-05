import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/dispatch.service.js", () => ({ dispatchPendingPushes: vi.fn() }));
vi.mock("../utils/pushSender.js", () => ({ isPushEnabled: vi.fn() }));

const { dispatchPendingPushes } = await import("../services/dispatch.service.js");
const { isPushEnabled } = await import("../utils/pushSender.js");
const { startPushDispatchScheduler } = await import("../pushDispatchScheduler.js");

afterEach(() => vi.useRealTimers());

describe("startPushDispatchScheduler", () => {
  it("does nothing when push is disabled", () => {
    vi.useFakeTimers();
    vi.mocked(isPushEnabled).mockReturnValue(false);

    startPushDispatchScheduler();
    vi.advanceTimersByTime(60_000);

    expect(dispatchPendingPushes).not.toHaveBeenCalled();
  });

  it("dispatches on an interval until stopped", () => {
    vi.useFakeTimers();
    vi.mocked(isPushEnabled).mockReturnValue(true);
    vi.mocked(dispatchPendingPushes).mockResolvedValue(0);

    const stop = startPushDispatchScheduler();
    vi.advanceTimersByTime(15_000);
    expect(dispatchPendingPushes).toHaveBeenCalledTimes(1);

    stop();
    vi.advanceTimersByTime(60_000);
    expect(dispatchPendingPushes).toHaveBeenCalledTimes(1);
  });

  it("logs a sanitized summary without the error message when a tick fails", async () => {
    vi.useFakeTimers();
    vi.mocked(isPushEnabled).mockReturnValue(true);
    vi.mocked(dispatchPendingPushes).mockRejectedValue(new Error("secret user@x.io"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    const stop = startPushDispatchScheduler();
    await vi.advanceTimersByTimeAsync(15_000);
    stop();

    expect(JSON.stringify(spy.mock.calls)).not.toContain("secret");
    expect(spy).toHaveBeenCalledWith("Push dispatch failed", expect.objectContaining({ name: "Error" }));
  });
});
