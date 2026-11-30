/** Why Web Push cannot be used in this browser, or `supported` when it can. */
export type PushSupport = "supported" | "unsupported" | "install-required";

type PushEnv = {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  userAgent: string;
  isStandalone: boolean;
};

function readEnv(): PushEnv {
  return {
    hasServiceWorker: typeof navigator !== "undefined" && "serviceWorker" in navigator,
    hasPushManager: typeof window !== "undefined" && "PushManager" in window,
    hasNotification: typeof window !== "undefined" && "Notification" in window,
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
    isStandalone:
      typeof window !== "undefined" &&
      (window.matchMedia?.("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true)
  };
}

/** Classifies Web Push availability; iOS/iPadOS only exposes it to apps added to the Home Screen, so a plain tab reports `install-required`. */
export function getPushSupport(env: PushEnv = readEnv()): PushSupport {
  const isIos = /iPad|iPhone|iPod/.test(env.userAgent);
  if (isIos && !env.isStandalone) return "install-required";
  return env.hasServiceWorker && env.hasPushManager && env.hasNotification ? "supported" : "unsupported";
}

/** Decodes a URL-safe base64 VAPID public key into the byte array `pushManager.subscribe` expects. */
export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** This device's current push subscription, or `null` when there is none or Web Push is unavailable. */
export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  if (getPushSupport() !== "supported") return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Rejects with a readable error if the service worker is not active within `ms`, instead of hanging on `serviceWorker.ready`. */
function activeRegistration(ms = 10_000): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("The service worker did not become active.")), ms)
    )
  ]);
}

/** Creates (or reuses) this device's push subscription, registering the service worker first if the page has none; the caller must already hold notification permission. */
export async function subscribeThisDevice(publicKey: string): Promise<PushSubscription> {
  if (!(await navigator.serviceWorker.getRegistration())) await navigator.serviceWorker.register("/sw.js");
  const registration = await activeRegistration();
  return (
    (await registration.pushManager.getSubscription()) ??
    registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey)
    })
  );
}

/** This device's push endpoint, or `null` when it has none or the lookup fails; never throws. */
export async function getCurrentPushEndpoint(): Promise<string | null> {
  try {
    return (await getCurrentSubscription())?.endpoint ?? null;
  } catch {
    return null;
  }
}

/** Drops this device's browser-side subscription and returns its endpoint (for the server-side delete), or `null` when none existed. */
export async function unsubscribeThisDevice(): Promise<string | null> {
  const subscription = await getCurrentSubscription();
  if (!subscription) return null;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  return endpoint;
}

/**
 * Registers the root-scoped service worker in built bundles only (`__SW_ENABLED__` is set by `vite build`, not by the dev
 * server); no-op where service workers are unavailable. It deliberately ignores `import.meta.env.PROD`, which follows
 * `NODE_ENV` and is false in a build made with `NODE_ENV=development` in the shared `.env`.
 */
export function registerServiceWorker(): void {
  if (typeof __SW_ENABLED__ === "undefined" || !__SW_ENABLED__ || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
