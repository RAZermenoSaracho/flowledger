import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useIsMobileViewport } from "../useIsMobileViewport";

const original = window.matchMedia;

function stubMatchMedia(matches: boolean) {
  const listeners = new Set<() => void>();
  const state = { matches };
  window.matchMedia = vi.fn(() => ({
    get matches() {
      return state.matches;
    },
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb)
  })) as unknown as typeof window.matchMedia;
  return (next: boolean) => {
    state.matches = next;
    listeners.forEach((cb) => cb());
  };
}

describe("useIsMobileViewport", () => {
  afterEach(() => {
    window.matchMedia = original;
  });

  it("reflects the media query and updates when it changes", () => {
    const setMatches = stubMatchMedia(true);
    const { result } = renderHook(() => useIsMobileViewport());
    expect(result.current).toBe(true);
    act(() => setMatches(false));
    expect(result.current).toBe(false);
  });
});
