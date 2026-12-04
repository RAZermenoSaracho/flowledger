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
});
