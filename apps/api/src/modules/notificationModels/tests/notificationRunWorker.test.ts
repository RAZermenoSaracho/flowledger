import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../../config/env.js";
import { prismaMock } from "../../../tests/helpers/prismaMock.js";

const claimNextRun = vi.fn();
const processRun = vi.fn();
const failLostRuns = vi.fn();
const applyRetention = vi.fn();
const runCreditCardReminders = vi.fn();
const notifyRunOutcome = vi.fn();
const failAbandonedRuns = vi.fn();
vi.mock("../services/notify.service.js", () => ({ notifyRunOutcome }));
vi.mock("../../notifications/services/creditCardReminders.service.js", () => ({ runCreditCardReminders }));
vi.mock("../services/claim.service.js", () => ({ claimNextRun }));
vi.mock("../services/processRun.service.js", () => ({ processRun }));
vi.mock("../services/maintenance.service.js", () => ({ failLostRuns, applyRetention, failAbandonedRuns }));

const { NotificationRunWorker } = await import("../notificationRunWorker.js");

const abortError = () => new DOMException("Aborted", "AbortError");

beforeEach(() => {
  vi.useFakeTimers();
  (env as { NOTIFICATION_PROCESSOR_MAX_CONCURRENT_GLOBAL: number }).NOTIFICATION_PROCESSOR_MAX_CONCURRENT_GLOBAL = 2;
  prismaMock.notificationWorker.create.mockResolvedValue({} as never);
  prismaMock.notificationWorker.updateMany.mockResolvedValue({ count: 1 } as never);
  prismaMock.notificationWorker.deleteMany.mockResolvedValue({ count: 1 } as never);
  prismaMock.notificationRun.updateMany.mockResolvedValue({ count: 1 } as never);
});
afterEach(() => vi.useRealTimers());

describe("NotificationRunWorker", () => {
  it("registers its row and runs maintenance at start", async () => {
    const w = new NotificationRunWorker();
    claimNextRun.mockResolvedValue(null);
    await w.start();
    expect(prismaMock.notificationWorker.create.mock.calls[0]![0]!.data).toMatchObject({ id: w.workerId, pid: process.pid });
    expect(failLostRuns).toHaveBeenCalledTimes(1);
    expect(applyRetention).toHaveBeenCalledTimes(1);
    await w.stop();
  });

  it("runs credit card reminders in maintenance and survives their failure", async () => {
    const w = new NotificationRunWorker();
    claimNextRun.mockResolvedValue(null);
    runCreditCardReminders.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "P2002" }));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await w.start();
    expect(runCreditCardReminders).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith("notification worker: credit card reminders failed", expect.objectContaining({ error: "P2002" }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runCreditCardReminders).toHaveBeenCalledTimes(2);
    logged.mockRestore();
    await w.stop();
  });

  it("claims at most the global limit in flight", async () => {
    const w = new NotificationRunWorker();
    claimNextRun.mockImplementation(async () => ({ id: `r${claimNextRun.mock.calls.length}` }));
    processRun.mockReturnValue(new Promise(() => {}));
    await w.tick();
    expect(claimNextRun).toHaveBeenCalledTimes(2);
    expect(processRun).toHaveBeenCalledTimes(2);
  });

  it("touches lastSeenAt every 15 s and runs maintenance every minute", async () => {
    const w = new NotificationRunWorker();
    claimNextRun.mockResolvedValue(null);
    await w.start();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(prismaMock.notificationWorker.updateMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.notificationWorker.updateMany.mock.calls[0]![0]).toMatchObject({ where: { id: w.workerId } });
    await vi.advanceTimersByTimeAsync(45_000);
    expect(failLostRuns).toHaveBeenCalledTimes(2);
    expect(applyRetention).toHaveBeenCalledTimes(2);
    await w.stop();
  });

  it("stop aborts sandbox runs and returns them to queued guarded by workerId, then deletes its row", async () => {
    const w = new NotificationRunWorker();
    claimNextRun.mockResolvedValueOnce({ id: "r1" }).mockResolvedValue(null);
    processRun.mockImplementation(
      (_run, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(abortError())))
    );
    await w.tick();
    await w.stop();
    expect(prismaMock.notificationRun.updateMany.mock.calls[0]![0]).toEqual({
      where: { id: "r1", status: "processing", workerId: w.workerId },
      data: { status: "queued", workerId: null, startedAt: null }
    });
    expect(prismaMock.notificationWorker.deleteMany).toHaveBeenCalledWith({ where: { id: w.workerId } });
    claimNextRun.mockClear();
    await w.tick();
    expect(claimNextRun).not.toHaveBeenCalled();
  });

  it("stop lets a run past its sandbox (create step) finish and never requeues it", async () => {
    const w = new NotificationRunWorker();
    claimNextRun.mockResolvedValueOnce({ id: "r1" }).mockResolvedValue(null);
    let finish!: () => void;
    processRun.mockReturnValue(new Promise<string>((resolve) => (finish = () => resolve("completed"))));
    await w.tick();
    const stopping = w.stop();
    finish();
    await stopping;
    expect(prismaMock.notificationRun.updateMany).not.toHaveBeenCalled();
  });

  it("fails a run whose processing throws unexpectedly, logging only the error code", async () => {
    const w = new NotificationRunWorker();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    claimNextRun.mockResolvedValueOnce({ id: "r1" }).mockResolvedValue(null);
    processRun.mockRejectedValue(Object.assign(new Error("Invalid value 'Compraste $1,234.50'"), { code: "P2000" }));
    await w.tick();
    await vi.waitFor(() => expect(prismaMock.notificationRun.updateMany).toHaveBeenCalled());
    expect(prismaMock.notificationRun.updateMany.mock.calls[0]![0]).toMatchObject({
      where: { id: "r1", status: "processing", workerId: w.workerId },
      data: { status: "failed", reason: "internal_error" }
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("Compraste");
    expect(JSON.stringify(log.mock.calls)).toContain("P2000");
    log.mockRestore();
    await w.stop();
  });

  it("on a later tick fails a run whose failure could not be saved, and never requeues it", async () => {
    const w = new NotificationRunWorker();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    claimNextRun.mockResolvedValueOnce({ id: "r1" }).mockResolvedValue(null);
    processRun.mockRejectedValue(new Error("database down"));
    prismaMock.notificationRun.updateMany.mockRejectedValueOnce(new Error("database down"));
    await w.tick();
    await vi.waitFor(() => expect(notifyRunOutcome).toHaveBeenCalled());
    failAbandonedRuns.mockClear();
    await w.tick();
    expect(failAbandonedRuns).toHaveBeenCalledWith(w.workerId, []);
    expect(processRun).toHaveBeenCalledTimes(1);
    expect(prismaMock.notificationRun.updateMany).toHaveBeenCalledTimes(1);
    log.mockRestore();
    await w.stop();
  });

  it("does not treat a run still executing as abandoned", async () => {
    const w = new NotificationRunWorker();
    claimNextRun.mockResolvedValueOnce({ id: "r1" }).mockResolvedValue(null);
    processRun.mockReturnValue(new Promise(() => {}));
    await w.tick();
    await w.tick();
    expect(failAbandonedRuns).toHaveBeenLastCalledWith(w.workerId, ["r1"]);
  });

  it("stop still removes the worker row when returning a run to the queue fails", async () => {
    const w = new NotificationRunWorker();
    claimNextRun.mockResolvedValueOnce({ id: "r1" }).mockResolvedValue(null);
    processRun.mockImplementation(
      (_run, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(abortError())))
    );
    prismaMock.notificationRun.updateMany.mockRejectedValueOnce(new Error("database down"));
    await w.tick();
    await expect(w.stop()).resolves.toBeUndefined();
    expect(prismaMock.notificationWorker.deleteMany).toHaveBeenCalledWith({ where: { id: w.workerId } });
  });

  it.each([
    ["after processing", () => processRun.mockResolvedValue("failed")],
    ["after an unexpected error", () => processRun.mockRejectedValue(new Error("boom"))]
  ])("asks for the outcome notification %s", async (_case, arrange) => {
    const w = new NotificationRunWorker();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    claimNextRun.mockResolvedValueOnce({ id: "r1" }).mockResolvedValue(null);
    arrange();
    await w.tick();
    await vi.waitFor(() => expect(notifyRunOutcome).toHaveBeenCalledWith(["r1"]));
    log.mockRestore();
    await w.stop();
  });

  it("stop resolves within 10 s even when a run hangs, leaving it processing", async () => {
    const w = new NotificationRunWorker();
    claimNextRun.mockResolvedValueOnce({ id: "r1" }).mockResolvedValue(null);
    processRun.mockReturnValue(new Promise(() => {}));
    await w.tick();
    const stopping = w.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    await stopping;
    expect(prismaMock.notificationRun.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.notificationWorker.deleteMany).toHaveBeenCalled();
  });
});
