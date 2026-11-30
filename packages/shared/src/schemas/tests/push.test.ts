import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint, pushSubscribeSchema, pushUnsubscribeSchema } from "../push.js";

const valid = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  keys: { p256dh: "BKey", auth: "authKey" }
};

describe("pushSubscribeSchema", () => {
  it("accepts a browser subscription with optional userAgent", () => {
    expect(pushSubscribeSchema.parse({ ...valid, userAgent: "UA" }).userAgent).toBe("UA");
  });

  it("rejects a non-URL endpoint and missing keys", () => {
    expect(pushSubscribeSchema.safeParse({ ...valid, endpoint: "nope" }).success).toBe(false);
    expect(pushSubscribeSchema.safeParse({ endpoint: valid.endpoint }).success).toBe(false);
    expect(
      pushSubscribeSchema.safeParse({ ...valid, keys: { p256dh: "", auth: "a" } }).success
    ).toBe(false);
  });
});

describe("pushUnsubscribeSchema", () => {
  it("requires a URL endpoint", () => {
    expect(pushUnsubscribeSchema.safeParse({ endpoint: valid.endpoint }).success).toBe(true);
    expect(pushUnsubscribeSchema.safeParse({ endpoint: "x" }).success).toBe(false);
  });
});

describe("isAllowedPushEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://api.push.apple.com/3/device/abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://FCM.GOOGLEAPIS.COM/fcm/send/abc"
  ])("accepts %s", (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(true);
    expect(pushUnsubscribeSchema.safeParse({ endpoint }).success).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://localhost/x",
    "https://127.0.0.1/x",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/x",
    "https://evil.example.com/fcm.googleapis.com",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilfcm.googleapis.com/x",
    "https://evil-push.apple.com/x",
    "https://push.apple.com/x",
    "https://user:pw@fcm.googleapis.com/x",
    "not a url"
  ])("rejects %s", (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(false);
    expect(pushUnsubscribeSchema.safeParse({ endpoint }).success).toBe(false);
    expect(pushSubscribeSchema.safeParse({ ...valid, endpoint }).success).toBe(false);
  });
});
