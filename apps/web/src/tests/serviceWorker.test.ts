import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

const source = readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");

function loadWorker(userAgent = "Mozilla/5.0 Chrome") {
  const handlers: Record<string, Handler> = {};
  const cachePut = vi.fn().mockResolvedValue(undefined);
  const self = {
    location: { origin: "https://app.example" },
    caches: { open: vi.fn().mockResolvedValue({ put: cachePut }) },
    navigator: { userAgent, setAppBadge: vi.fn().mockResolvedValue(undefined), clearAppBadge: vi.fn().mockResolvedValue(undefined) },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(), matchAll: vi.fn().mockResolvedValue([]), openWindow: vi.fn().mockResolvedValue(undefined) },
    registration: { showNotification: vi.fn().mockResolvedValue(undefined) },
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    }
  };
  new Function("self", source)(self);
  return { handlers, self, cachePut };
}

async function firePush(handlers: Record<string, Handler>, payload: unknown) {
  let pending: Promise<unknown> = Promise.resolve();
  handlers.push!({
    data: { json: () => payload },
    waitUntil: (promise: Promise<unknown>) => {
      pending = promise;
    }
  });
  await pending;
}

async function fireClick(handlers: Record<string, Handler>, data: unknown) {
  const close = vi.fn();
  let pending: Promise<unknown> = Promise.resolve();
  handlers.notificationclick!({
    notification: { close, data },
    waitUntil: (promise: Promise<unknown>) => {
      pending = promise;
    }
  });
  await pending;
  return close;
}

const payload = {
  title: "FlowLedger",
  body: "A balance was updated",
  tag: "n1",
  data: { notificationId: "n1", url: "/debts?tab=pending", unreadCount: 2 }
};

describe("service worker", () => {
  let worker: ReturnType<typeof loadWorker>;

  beforeEach(() => {
    worker = loadWorker();
  });

  it("shows the notification with the tag and sets the app badge", async () => {
    await firePush(worker.handlers, payload);

    expect(worker.self.navigator.setAppBadge).toHaveBeenCalledWith(2);
    expect(worker.self.registration.showNotification).toHaveBeenCalledWith(
      "FlowLedger",
      expect.objectContaining({ body: "A balance was updated", tag: "n1", data: payload.data })
    );
  });

  it("clears the badge when nothing is unread", async () => {
    await firePush(worker.handlers, { ...payload, data: { ...payload.data, unreadCount: 0 } });

    expect(worker.self.navigator.clearAppBadge).toHaveBeenCalled();
  });

  it("messages a focused window instead of showing an OS notification", async () => {
    const postMessage = vi.fn();
    worker.self.clients.matchAll.mockResolvedValue([{ focused: true, postMessage }]);

    await firePush(worker.handlers, payload);

    expect(postMessage).toHaveBeenCalledWith({ type: "flowledger:push", notificationId: "n1" });
    expect(worker.self.registration.showNotification).not.toHaveBeenCalled();
  });

  it("always shows the notification on iOS even when focused", async () => {
    const ios = loadWorker("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)");
    ios.self.clients.matchAll.mockResolvedValue([{ focused: true, postMessage: vi.fn() }]);

    await firePush(ios.handlers, payload);

    expect(ios.self.registration.showNotification).toHaveBeenCalled();
  });

  it("ignores a malformed push", async () => {
    worker.handlers.push!({ data: { json: () => { throw new Error("bad"); } }, waitUntil: vi.fn() });

    expect(worker.self.registration.showNotification).not.toHaveBeenCalled();
  });

  it("opens a new window at the target on click and stashes it for the app", async () => {
    const close = await fireClick(worker.handlers, { url: "/debts?tab=pending", notificationId: "n1" });

    expect(close).toHaveBeenCalled();
    expect(worker.self.clients.openWindow).toHaveBeenCalledWith("/debts?tab=pending");
    const stored = JSON.parse(await (worker.cachePut.mock.calls[0]![1] as Response).text());
    expect(stored).toMatchObject({ url: "/debts?tab=pending", notificationId: "n1" });
  });

  it("messages the open window and focuses it without opening a duplicate", async () => {
    const existing = { focus: vi.fn().mockResolvedValue(undefined), postMessage: vi.fn() };
    worker.self.clients.matchAll.mockResolvedValue([existing]);

    await fireClick(worker.handlers, { url: "/accounts", notificationId: "n1" });

    expect(existing.postMessage).toHaveBeenCalledWith({ type: "flowledger:navigate", url: "/accounts", notificationId: "n1" });
    expect(existing.focus).toHaveBeenCalled();
    expect(worker.self.clients.openWindow).not.toHaveBeenCalled();
  });

  it("still navigates when focus() rejects (iOS)", async () => {
    const existing = { focus: vi.fn().mockRejectedValue(new Error("nope")), postMessage: vi.fn() };
    worker.self.clients.matchAll.mockResolvedValue([existing]);

    await fireClick(worker.handlers, { url: "/accounts" });

    expect(existing.postMessage).toHaveBeenCalled();
  });

  it("survives openWindow rejecting", async () => {
    worker.self.clients.openWindow.mockRejectedValue(new Error("nope"));

    await expect(fireClick(worker.handlers, { url: "/accounts" })).resolves.toBeDefined();
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil", undefined])(
    "falls back to the notification page for unsafe target %s",
    async (url) => {
      await fireClick(worker.handlers, { url, notificationId: "n 1" });

      expect(worker.self.clients.openWindow).toHaveBeenCalledWith("/notifications?notificationId=n%201");
    }
  );

  it("falls back to the root with no usable target or id", async () => {
    await fireClick(worker.handlers, { url: "https://evil.example" });

    expect(worker.self.clients.openWindow).toHaveBeenCalledWith("/");
  });
});
