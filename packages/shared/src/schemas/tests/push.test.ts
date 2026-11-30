import { describe, expect, it } from "vitest";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "../push.js";

const valid = {
  endpoint: "https://push.example.com/send/abc",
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
