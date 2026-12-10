import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../utils/pushSender.js", () => ({ sendPush: vi.fn() }));

const { sendPush } = await import("../../utils/pushSender.js");
const { dispatchPendingPushes, PUSH_WINDOW_MS } = await import("../dispatch.service.js");

const now = new Date("2026-11-30T12:00:00Z");
const notification = {
  id: "n1",
  userId: "user-1",
  type: "debt_owes_money" as const,
  metadata: { participantId: "p1", amount: 1234.5 }
};
const subscription = { id: "s1", userId: "user-1", endpoint: "https://push.example/1", p256dh: "k", auth: "a" };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  prismaMock.notification.findMany.mockResolvedValue([notification] as never);
  prismaMock.notification.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.notification.count.mockResolvedValue(3);
  prismaMock.pushSubscription.findMany.mockResolvedValue([subscription] as never);
});

describe("dispatchPendingPushes", () => {
  it("only considers unread, unpushed notifications inside the window", async () => {
    await dispatchPendingPushes(now);

    expect(prismaMock.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { pushedAt: null, readAt: null, createdAt: { gte: new Date(now.getTime() - PUSH_WINDOW_MS) } }
      })
    );
  });

  it("sends a generic payload with no financial details and records success", async () => {
    const claimed = await dispatchPendingPushes(now);

    expect(claimed).toBe(1);
    expect(sendPush).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(sendPush).mock.calls[0]![1] as Record<string, unknown>;
    expect(payload).toEqual({
      title: "FlowLedger",
      body: "A balance was updated",
      tag: "n1",
      data: { notificationId: "n1", url: "/debts?debtId=p1&tab=iOwe", unreadCount: 3 }
    });
    expect(JSON.stringify(payload)).not.toContain("1234");
    expect(prismaMock.pushSubscription.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { lastSuccessAt: now }
    });
  });

  it("skips a notification another instance already claimed", async () => {
    prismaMock.notification.updateMany.mockResolvedValue({ count: 0 });

    expect(await dispatchPendingPushes(now)).toBe(0);
    expect(sendPush).not.toHaveBeenCalled();
  });

  it("does not send when the user has no subscriptions", async () => {
    prismaMock.pushSubscription.findMany.mockResolvedValue([]);

    await dispatchPendingPushes(now);

    expect(sendPush).not.toHaveBeenCalled();
  });

  it("deletes a subscription the push service reports gone (410 and 404)", async () => {
    vi.mocked(sendPush).mockRejectedValue(Object.assign(new Error("gone"), { statusCode: 410 }));
    await dispatchPendingPushes(now);
    expect(prismaMock.pushSubscription.deleteMany).toHaveBeenCalledWith({ where: { id: "s1" } });

    vi.mocked(sendPush).mockRejectedValue(Object.assign(new Error("nf"), { statusCode: 404 }));
    await dispatchPendingPushes(now);
    expect(prismaMock.pushSubscription.deleteMany).toHaveBeenCalledTimes(2);
  });

  it("keeps the subscription and never throws on other push failures", async () => {
    vi.mocked(sendPush).mockRejectedValue(Object.assign(new Error("boom"), { statusCode: 500 }));

    await expect(dispatchPendingPushes(now)).resolves.toBe(1);
    expect(prismaMock.pushSubscription.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.notification.delete).not.toHaveBeenCalled();
  });

  it("logs a sanitized summary without the error message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    prismaMock.pushSubscription.findMany.mockRejectedValue(new Error("secret user@x.io"));

    await dispatchPendingPushes(now);

    expect(JSON.stringify(spy.mock.calls)).not.toContain("secret");
    expect(spy).toHaveBeenCalledWith("Push delivery failed", expect.objectContaining({ name: "Error" }));
  });

  it("keeps processing when a lookup fails for one notification", async () => {
    prismaMock.notification.findMany.mockResolvedValue([notification, { ...notification, id: "n2" }] as never);
    prismaMock.pushSubscription.findMany.mockRejectedValueOnce(new Error("db"));

    await expect(dispatchPendingPushes(now)).resolves.toBe(2);
    expect(sendPush).toHaveBeenCalledTimes(1);
  });
});
