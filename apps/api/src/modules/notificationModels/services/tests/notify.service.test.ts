import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { notifyRunOutcome } from "../notify.service.js";

const off = { notifyOnSuccess: false, notifyOnFailure: false, notifyOnSkip: false };
const run = (status: string, flags: Partial<typeof off> = {}, over: object = {}) => ({
  id: "r1",
  userId: "u1",
  modelId: "m1",
  status,
  finishedAt: new Date("2026-06-01T12:30:00Z"),
  model: { name: "Card", ...off, ...flags },
  ...over
});
const inserted = () => prismaMock.notification.createMany.mock.calls.flatMap((call) => call[0]!.data as never[]) as Record<string, unknown>[];
const hour = (iso: string) => Math.floor(Date.parse(iso) / 3_600_000);

async function notify(rows: unknown[]) {
  prismaMock.notificationRun.findMany.mockResolvedValue(rows as never);
  prismaMock.notification.createMany.mockResolvedValue({ count: 1 });
  await notifyRunOutcome(["r1"]);
}

describe("notifyRunOutcome", () => {
  it("reads only terminal runs among the given ids", async () => {
    await notify([]);
    expect(prismaMock.notificationRun.findMany.mock.calls[0]![0]!.where).toEqual({
      id: { in: ["r1"] },
      status: { in: ["completed", "failed", "skipped"] }
    });
    expect(prismaMock.notification.createMany).not.toHaveBeenCalled();
  });

  it.each([
    ["completed", "notifyOnSuccess", "notification_run_completed", "run:r1"],
    ["failed", "notifyOnFailure", "notification_run_failed", `run-failed:m1:${hour("2026-06-01T12:00:00Z")}`],
    ["skipped", "notifyOnSkip", "notification_run_skipped", "run:r1"]
  ])("notifies a %s run only when %s is on", async (status, flag, type, dedupeKey) => {
    await notify([run(status)]);
    expect(prismaMock.notification.createMany).not.toHaveBeenCalled();

    await notify([run(status, { [flag]: true })]);
    expect(inserted()).toEqual([expect.objectContaining({ userId: "u1", type, dedupeKey, metadata: { modelId: "m1", runId: "r1" } })]);
    expect(prismaMock.notification.createMany.mock.calls[0]![0]!.skipDuplicates).toBe(true);
  });

  it("keys failures by model and clock hour, so the unique key drops the rest of the hour", async () => {
    const at = (id: string, iso: string) => run("failed", { notifyOnFailure: true }, { id, finishedAt: new Date(iso) });
    await notify([at("a", "2026-06-01T12:00:00Z"), at("b", "2026-06-01T12:59:59Z"), at("c", "2026-06-01T13:00:00Z")]);
    const keys = inserted().map((row) => row.dedupeKey);
    expect(keys).toEqual([keys[0], keys[0], `run-failed:m1:${hour("2026-06-01T13:00:00Z")}`]);
  });

  it("says more failures may be in the logs and names only the model", async () => {
    await notify([run("failed", { notifyOnFailure: true }, { text: "Compraste $10", reason: "secret reason" })]);
    const [row] = inserted();
    expect(row!.message).toContain("Card");
    expect(row!.message).toMatch(/more failures.*logs/i);
    expect(JSON.stringify(row)).not.toMatch(/Compraste|secret reason|\$10/);
  });

  it("never throws when reading or inserting fails, logging only the error code", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    prismaMock.notificationRun.findMany.mockResolvedValue([run("failed", { notifyOnFailure: true })] as never);
    prismaMock.notification.createMany.mockRejectedValue(Object.assign(new Error("secret"), { code: "P2000" }));
    await expect(notifyRunOutcome(["r1"])).resolves.toBeUndefined();

    prismaMock.notificationRun.findMany.mockRejectedValue(new Error("secret"));
    await expect(notifyRunOutcome(["r1"])).resolves.toBeUndefined();
    expect(JSON.stringify(log.mock.calls)).toContain("P2000");
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
    expect(prismaMock.notificationRun.updateMany).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
