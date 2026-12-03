import { useSyncExternalStore } from "react";

/** Below Tailwind's `lg` breakpoint, where the sidebar is replaced by the mobile top bar and bottom nav. */
const MOBILE_QUERY = "(max-width: 1023.98px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(MOBILE_QUERY);
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

function getSnapshot() {
  return window.matchMedia?.(MOBILE_QUERY).matches ?? false;
}

/** True while the viewport is narrower than the `lg` breakpoint (the layout's mobile mode); false when `matchMedia` is unavailable. */
export function useIsMobileViewport(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
