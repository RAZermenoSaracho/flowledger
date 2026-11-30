import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getCurrentPushEndpoint,
  getCurrentSubscription,
  getPushSupport,
  registerServiceWorker,
  subscribeThisDevice,
  unsubscribeThisDevice,
  urlBase64ToUint8Array
} from "../pushDevice";

const full = {
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  userAgent: "Mozilla/5.0 Chrome",
  isStandalone: false
};

describe("getPushSupport", () => {
  it("is supported when the push APIs exist", () => {
    expect(getPushSupport(full)).toBe("supported");
  });

  it("is unsupported when any API is missing", () => {
    expect(getPushSupport({ ...full, hasPushManager: false })).toBe("unsupported");
    expect(getPushSupport({ ...full, hasServiceWorker: false })).toBe("unsupported");
    expect(getPushSupport({ ...full, hasNotification: false })).toBe("unsupported");
  });

  it("requires installing to the Home Screen on iOS tabs only", () => {
    const ios = { ...full, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari" };
    expect(getPushSupport(ios)).toBe("install-required");
    expect(getPushSupport({ ...ios, isStandalone: true })).toBe("supported");
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes url-safe base64 with missing padding", () => {
    expect(Array.from(urlBase64ToUint8Array("_-8"))).toEqual([255, 239]);
  });
});

describe("service worker based helpers", () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");

  afterEach(() => {
    if (original) Object.defineProperty(navigator, "serviceWorker", original);
    else delete (navigator as unknown as Record<string, unknown>).serviceWorker;
    delete (window as unknown as Record<string, unknown>).PushManager;
    delete (window as unknown as Record<string, unknown>).Notification;
  });

  function installPush(subscription: unknown) {
    const pushManager = {
      getSubscription: vi.fn().mockResolvedValue(subscription),
      subscribe: vi.fn().mockResolvedValue({ endpoint: "https://push.example/new" })
    };
    const registration = { pushManager };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue(registration),
        ready: Promise.resolve(registration),
        register: vi.fn().mockResolvedValue(registration)
      }
    });
    (window as unknown as Record<string, unknown>).PushManager = class {};
    (window as unknown as Record<string, unknown>).Notification = class {};
    return pushManager;
  }

  it("returns no subscription when push is unsupported", async () => {
    expect(await getCurrentSubscription()).toBeNull();
    expect(await unsubscribeThisDevice()).toBeNull();
  });

  it("reuses an existing subscription and otherwise subscribes with userVisibleOnly", async () => {
    const existing = { endpoint: "https://push.example/old" };
    installPush(existing);
    expect(await subscribeThisDevice("_-8")).toBe(existing);

    const pushManager = installPush(null);
    await subscribeThisDevice("_-8");
    expect(pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true })
    );
  });

  it("registers the service worker when the page has none before subscribing", async () => {
    const pushManager = installPush(null);
    (navigator.serviceWorker.getRegistration as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

    await subscribeThisDevice("_-8");

    expect(navigator.serviceWorker.register).toHaveBeenCalledWith("/sw.js");
    expect(pushManager.subscribe).toHaveBeenCalled();
  });

  it("fails instead of hanging when the service worker never activates", async () => {
    vi.useFakeTimers();
    installPush(null);
    Object.defineProperty(navigator.serviceWorker, "ready", { configurable: true, value: new Promise(() => {}) });

    const result = expect(subscribeThisDevice("_-8")).rejects.toThrow("did not become active");
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    vi.useRealTimers();
  });

  it("unsubscribes this device and returns its endpoint", async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true);
    installPush({ endpoint: "https://push.example/old", unsubscribe });

    expect(await unsubscribeThisDevice()).toBe("https://push.example/old");
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("reports this device's endpoint, or null when there is none or push is unavailable", async () => {
    expect(await getCurrentPushEndpoint()).toBeNull();

    installPush({ endpoint: "https://push.example/old" });
    expect(await getCurrentPushEndpoint()).toBe("https://push.example/old");

    installPush(null);
    expect(await getCurrentPushEndpoint()).toBeNull();
  });

  it("registers the root service worker in production builds", () => {
    installPush(null);
    vi.stubGlobal("__SW_ENABLED__", true);

    registerServiceWorker();

    expect(navigator.serviceWorker.register).toHaveBeenCalledWith("/sw.js");
    vi.unstubAllGlobals();
  });

  it("does not register the service worker outside built bundles", () => {
    installPush(null);
    vi.stubGlobal("__SW_ENABLED__", false);

    registerServiceWorker();

    expect(navigator.serviceWorker.register).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
