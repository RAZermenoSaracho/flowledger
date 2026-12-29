import { vi } from "vitest";

/** Mock of the currency rate service whose display rate is the mocked `getExchangeRate`, current, or `null` when it rejects. */
export function rateServiceMock() {
  const getExchangeRate = vi.fn();
  return {
    getExchangeRate,
    getDisplayRate: vi.fn(async (from: string, to: string) => {
      try {
        return { rate: (await getExchangeRate(from, to)) as number, stale: false };
      } catch {
        return null;
      }
    })
  };
}
