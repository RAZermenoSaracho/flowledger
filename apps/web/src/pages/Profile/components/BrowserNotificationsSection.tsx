import { usePushSubscription, type PushStatus } from "../hooks/usePushSubscription";

const STATUS_TEXT: Record<PushStatus, string> = {
  loading: "Checking this device...",
  "server-disabled": "Browser notifications are not available on this server.",
  unsupported: "This browser does not support browser notifications.",
  "install-required":
    "On iPhone and iPad, add FlowLedger to your Home Screen and open it from there to turn on browser notifications.",
  blocked: "Notifications are blocked for this site in your browser settings. Allow them there.",
  "sync-failed": "This device has a browser subscription, but FlowLedger could not confirm it. Check your connection and retry.",
  off: "Off on this device. Turn it on to register this browser. Alerts carry no amounts or names.",
  on: "On for this device. Alerts carry no amounts or names."
};

/** Per-device browser push toggle with an honest status line; independent of the in-app notifications. */
export function BrowserNotificationsSection() {
  const { status, isBusy, error, enable, disable, retry } = usePushSubscription();
  const canToggle = status === "on" || status === "off" || status === "sync-failed";

  return (
    <section>
      <h3 className="text-lg font-semibold">Browser notifications</h3>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Get a system notification for new FlowLedger notifications on this device, even when the app is closed.
        While FlowLedger is open and focused on this device, new alerts appear in the bell instead of a system popup.
      </p>
      <label className="mt-4 flex items-center justify-between gap-4 rounded-md border border-slate-200 p-4 dark:border-slate-700">
        <span>
          <span className="block text-sm font-semibold text-ink dark:text-slate-100">Notify me on this device</span>
          <span className="mt-1 block text-sm text-slate-500 dark:text-slate-400">{STATUS_TEXT[status]}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Browser notifications"
          className="h-5 w-5 shrink-0 accent-pine"
          checked={status === "on" || status === "sync-failed"}
          disabled={!canToggle || isBusy}
          onChange={(event) => void (event.target.checked ? enable() : disable())}
        />
      </label>
      {status === "sync-failed" ? (
        <button type="button" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-pine underline disabled:opacity-50"
          disabled={isBusy}
          onClick={retry}>
          Retry
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </section>
  );
}
