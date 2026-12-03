import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";

vi.mock("../../../../utils/pushDevice", () => ({
  getPushSupport: vi.fn(),
  getCurrentSubscription: vi.fn(),
  subscribeThisDevice: vi.fn(),
  unsubscribeThisDevice: vi.fn()
}));

const device = await import("../../../../utils/pushDevice");
const { BrowserNotificationsSection } = await import("../BrowserNotificationsSection");

const API_URL = "http://localhost:4000";
const config = (body: { enabled: boolean; publicKey?: string }) => server.use(http.get(`${API_URL}/push/config`, () => HttpResponse.json(body)));
const fakeSubscription = {
  endpoint: "https://push.example/1",
  toJSON: () => ({ endpoint: "https://push.example/1", keys: { p256dh: "k", auth: "a" } })
};

beforeEach(() => {
  vi.mocked(device.getPushSupport).mockReturnValue("supported");
  vi.mocked(device.getCurrentSubscription).mockResolvedValue(null);
  vi.stubGlobal("Notification", { permission: "default", requestPermission: vi.fn().mockResolvedValue("granted") });
});

afterEach(() => vi.unstubAllGlobals());

describe("BrowserNotificationsSection", () => {
  it("explains when the server has push disabled", async () => {
    config({ enabled: false });
    renderWithProviders(<BrowserNotificationsSection />);

    expect(await screen.findByText(/not available on this server/i)).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeDisabled();
  });

  it("explains an unsupported browser and the iOS install requirement", async () => {
    config({ enabled: true, publicKey: "pk" });
    vi.mocked(device.getPushSupport).mockReturnValue("unsupported");
    const { unmount } = renderWithProviders(<BrowserNotificationsSection />);
    expect(await screen.findByText(/does not support browser notifications/i)).toBeInTheDocument();
    unmount();

    vi.mocked(device.getPushSupport).mockReturnValue("install-required");
    renderWithProviders(<BrowserNotificationsSection />);
    expect(await screen.findByText(/add FlowLedger to your Home Screen/i)).toBeInTheDocument();
  });

  it("shows blocked permission with the toggle disabled", async () => {
    config({ enabled: true, publicKey: "pk" });
    vi.stubGlobal("Notification", { permission: "denied", requestPermission: vi.fn() });
    renderWithProviders(<BrowserNotificationsSection />);

    expect(await screen.findByText(/blocked for this site/i)).toBeInTheDocument();
    expect(screen.getByRole("switch")).toBeDisabled();
  });

  it("requests permission from the click, subscribes and registers the device", async () => {
    config({ enabled: true, publicKey: "pk" });
    vi.mocked(device.subscribeThisDevice).mockResolvedValue(fakeSubscription as never);
    let saved: unknown;
    server.use(
      http.post(`${API_URL}/push/subscriptions`, async ({ request }) => {
        saved = await request.json();
        return HttpResponse.json({ ok: true }, { status: 201 });
      })
    );
    renderWithProviders(<BrowserNotificationsSection />);

    const toggle = await screen.findByRole("switch");
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);

    await waitFor(() => expect(toggle).toBeChecked());
    expect(Notification.requestPermission).toHaveBeenCalled();
    expect(device.subscribeThisDevice).toHaveBeenCalledWith("pk");
    expect(saved).toMatchObject({ endpoint: "https://push.example/1", keys: { p256dh: "k", auth: "a" } });
  });

  it("stays off when permission is not granted", async () => {
    config({ enabled: true, publicKey: "pk" });
    vi.stubGlobal("Notification", { permission: "default", requestPermission: vi.fn().mockResolvedValue("denied") });
    renderWithProviders(<BrowserNotificationsSection />);

    const toggle = await screen.findByRole("switch");
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);

    expect(await screen.findByText(/blocked for this site/i)).toBeInTheDocument();
    expect(device.subscribeThisDevice).not.toHaveBeenCalled();
  });

  it("turns off this device and deletes its server subscription", async () => {
    config({ enabled: true, publicKey: "pk" });
    vi.stubGlobal("Notification", { permission: "granted", requestPermission: vi.fn() });
    vi.mocked(device.getCurrentSubscription).mockResolvedValue(fakeSubscription as never);
    vi.mocked(device.unsubscribeThisDevice).mockResolvedValue("https://push.example/1");
    let deleted: unknown;
    server.use(
      http.post(`${API_URL}/push/subscriptions`, () => HttpResponse.json({ ok: true }, { status: 201 })),
      http.delete(`${API_URL}/push/subscriptions`, async ({ request }) => {
        deleted = await request.json();
        return new HttpResponse(null, { status: 204 });
      })
    );
    renderWithProviders(<BrowserNotificationsSection />);

    const toggle = await screen.findByRole("switch");
    await waitFor(() => expect(toggle).toBeChecked());
    await userEvent.click(toggle);

    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(deleted).toEqual({ endpoint: "https://push.example/1" });
  });

  it("reports a failed enable", async () => {
    config({ enabled: true, publicKey: "pk" });
    vi.mocked(device.subscribeThisDevice).mockRejectedValue(new Error("boom"));
    renderWithProviders(<BrowserNotificationsSection />);

    const toggle = await screen.findByRole("switch");
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not create a push subscription \(boom\)/i);
    expect(toggle).not.toBeChecked();
  });

  it("reports a failed server save and drops the browser subscription", async () => {
    config({ enabled: true, publicKey: "pk" });
    const unsubscribe = vi.fn().mockResolvedValue(true);
    vi.mocked(device.subscribeThisDevice).mockResolvedValue({ ...fakeSubscription, unsubscribe } as never);
    server.use(http.post(`${API_URL}/push/subscriptions`, () => HttpResponse.json({ message: "no" }, { status: 400 })));
    renderWithProviders(<BrowserNotificationsSection />);

    const toggle = await screen.findByRole("switch");
    await waitFor(() => expect(toggle).toBeEnabled());
    await userEvent.click(toggle);

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not save this device/i);
    expect(unsubscribe).toHaveBeenCalled();
    expect(toggle).not.toBeChecked();
  });

  it("re-registers an existing browser subscription on load before showing On", async () => {
    config({ enabled: true, publicKey: "pk" });
    vi.stubGlobal("Notification", { permission: "granted", requestPermission: vi.fn() });
    vi.mocked(device.getCurrentSubscription).mockResolvedValue(fakeSubscription as never);
    let saved: unknown;
    server.use(
      http.post(`${API_URL}/push/subscriptions`, async ({ request }) => {
        saved = await request.json();
        return HttpResponse.json({ ok: true }, { status: 201 });
      })
    );
    renderWithProviders(<BrowserNotificationsSection />);

    await waitFor(() => expect(screen.getByRole("switch")).toBeChecked());
    expect(saved).toMatchObject({ endpoint: "https://push.example/1" });
  });

  it("does not show On when the server cannot confirm the device, and retries", async () => {
    config({ enabled: true, publicKey: "pk" });
    vi.stubGlobal("Notification", { permission: "granted", requestPermission: vi.fn() });
    vi.mocked(device.getCurrentSubscription).mockResolvedValue(fakeSubscription as never);
    server.use(http.post(`${API_URL}/push/subscriptions`, () => HttpResponse.json({ message: "no" }, { status: 500 })));
    renderWithProviders(<BrowserNotificationsSection />);

    expect(await screen.findByText(/could not confirm it/i)).toBeInTheDocument();
    expect(screen.getByRole("switch")).not.toBeChecked();

    server.use(http.post(`${API_URL}/push/subscriptions`, () => HttpResponse.json({ ok: true }, { status: 201 })));
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("switch")).toBeChecked());
  });

  it("shows Off when permission is granted but this device has no subscription", async () => {
    config({ enabled: true, publicKey: "pk" });
    vi.stubGlobal("Notification", { permission: "granted", requestPermission: vi.fn() });
    renderWithProviders(<BrowserNotificationsSection />);

    expect(await screen.findByText(/Off on this device/i)).toBeInTheDocument();
    expect(screen.getByRole("switch")).not.toBeChecked();
  });

  it("explains that a focused app shows alerts in the bell", async () => {
    config({ enabled: true, publicKey: "pk" });
    renderWithProviders(<BrowserNotificationsSection />);
    expect(await screen.findByText(/appear in the bell instead of a system popup/i)).toBeInTheDocument();
  });
});
