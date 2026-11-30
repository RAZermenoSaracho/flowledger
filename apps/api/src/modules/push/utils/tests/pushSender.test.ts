import { describe, expect, it, vi } from "vitest";

vi.mock("web-push", () => ({ default: { sendNotification: vi.fn() } }));

const webpush = (await import("web-push")).default;
const { env } = await import("../../../../config/env.js");
const { isPushEnabled, sendPush } = await import("../pushSender.js");

describe("isPushEnabled", () => {
  it("requires all three VAPID variables", () => {
    env.VAPID_PUBLIC_KEY = "pub";
    env.VAPID_PRIVATE_KEY = "priv";
    env.VAPID_SUBJECT = undefined;
    expect(isPushEnabled()).toBe(false);

    env.VAPID_SUBJECT = "mailto:ops@example.com";
    expect(isPushEnabled()).toBe(true);
  });
});

describe("sendPush", () => {
  it("encrypts via web-push with VAPID details and a JSON payload", async () => {
    env.VAPID_PUBLIC_KEY = "pub";
    env.VAPID_PRIVATE_KEY = "priv";
    env.VAPID_SUBJECT = "mailto:ops@example.com";

    await sendPush({ endpoint: "https://push.example/1", p256dh: "k", auth: "a" }, { title: "FlowLedger" });

    expect(webpush.sendNotification).toHaveBeenCalledWith(
      { endpoint: "https://push.example/1", keys: { p256dh: "k", auth: "a" } },
      '{"title":"FlowLedger"}',
      expect.objectContaining({
        timeout: 10_000,
        vapidDetails: { subject: "mailto:ops@example.com", publicKey: "pub", privateKey: "priv" }
      })
    );
  });
});
