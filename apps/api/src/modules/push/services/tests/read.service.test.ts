import { describe, expect, it, vi } from "vitest";

vi.mock("../../utils/pushSender.js", () => ({ isPushEnabled: vi.fn() }));

const { isPushEnabled } = await import("../../utils/pushSender.js");
const { getPushConfig } = await import("../read.service.js");

describe("getPushConfig", () => {
  it("reports disabled without a public key when VAPID is not configured", () => {
    vi.mocked(isPushEnabled).mockReturnValue(false);

    expect(getPushConfig()).toEqual({ enabled: false });
  });

  it("reports enabled with the configured public key", async () => {
    vi.mocked(isPushEnabled).mockReturnValue(true);
    const { env } = await import("../../../../config/env.js");
    env.VAPID_PUBLIC_KEY = "pub";

    expect(getPushConfig()).toEqual({ enabled: true, publicKey: "pub" });
  });
});
