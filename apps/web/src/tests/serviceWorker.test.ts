import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

const source = readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");

function loadWorker(userAgent = "Mozilla/5.0 Chrome") {
  const handlers: Record<string, Handler> = {};
  const self = {
    navigator: { userAgent, setAppBadge: vi.fn().mockResolvedValue(undefined), clearAppBadge: vi.fn().mockResolvedValue(undefined) },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(), matchAll: vi.fn().mockResolvedValue([]), openWindow: vi.fn().mockResolvedValue(undefined) },
    registration: { showNotification: vi.fn().mockResolvedValue(undefined) },
    addEventListener: (type: string, handler: Handler) => {
      handlers[type] = handler;
    }
  };
  new Function("self", source)(self);
  return { handlers, self };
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

  it("opens a new window at the relative target on click", async () => {
    const close = await fireClick(worker.handlers, { url: "/debts?tab=pending" });

    expect(close).toHaveBeenCalled();
    expect(worker.self.clients.openWindow).toHaveBeenCalledWith("/debts?tab=pending");
  });

  it("focuses an open window and asks it to navigate", async () => {
    const existing = { focus: vi.fn().mockResolvedValue(undefined), postMessage: vi.fn() };
    worker.self.clients.matchAll.mockResolvedValue([existing]);

    await fireClick(worker.handlers, { url: "/accounts" });

    expect(existing.focus).toHaveBeenCalled();
    expect(existing.postMessage).toHaveBeenCalledWith({ type: "flowledger:navigate", url: "/accounts" });
    expect(worker.self.clients.openWindow).not.toHaveBeenCalled();
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil", undefined])(
    "falls back to the root for unsafe target %s",
    async (url) => {
      await fireClick(worker.handlers, { url });

      expect(worker.self.clients.openWindow).toHaveBeenCalledWith("/");
    }
  );
});
