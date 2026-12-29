import { beforeEach, describe, expect, it, vi } from "vitest";

const findUnique = vi.fn();
const upsert = vi.fn();
const getCryptoUsdtPrice = vi.fn();
const getBinanceTickerFetchedAt = vi.fn();

vi.mock("../../../../../../db/prisma.js", () => ({ prisma: { securityQuote: { findUnique, upsert } } }));
vi.mock("../read.service.js", () => ({ getCryptoUsdtPrice }));
vi.mock("../../binance.client.js", () => ({ getBinanceTickerFetchedAt }));

const { getCryptoUsdtQuote } = await import("../quote.service.js");
const fetchedAt = new Date("2026-12-20T10:00:00Z");

beforeEach(() => {
  findUnique.mockReset().mockResolvedValue(null);
  upsert.mockReset();
  getCryptoUsdtPrice.mockReset();
  getBinanceTickerFetchedAt.mockReturnValue(fetchedAt);
});

describe("getCryptoUsdtQuote", () => {
  it("returns no time and stores nothing for the USDT identity or an unpublished coin", async () => {
    getCryptoUsdtPrice.mockResolvedValueOnce(1).mockResolvedValueOnce(null);

    expect(await getCryptoUsdtQuote("USDT")).toEqual({ price: 1, fetchedAt: null });
    expect(await getCryptoUsdtQuote("XMR")).toBeNull();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("answers from the stored row only when no price list can be loaded", async () => {
    getCryptoUsdtPrice.mockRejectedValue(new Error("down"));
    findUnique.mockResolvedValueOnce({ price: "3000", checkedAt: fetchedAt });

    expect(await getCryptoUsdtQuote("ETH")).toEqual({ price: 3000, fetchedAt });
    expect(findUnique).toHaveBeenCalledWith({ where: { symbol_exchange: { symbol: "ETH", exchange: "BINANCE" } } });
    await expect(getCryptoUsdtQuote("ETH")).rejects.toThrow("down");
  });

  it("does not wait for the write", async () => {
    getCryptoUsdtPrice.mockResolvedValue(60000);
    upsert.mockReturnValue(new Promise(() => {}));

    expect(await getCryptoUsdtQuote("BTC")).toEqual({ price: 60000, fetchedAt });
    expect(upsert).toHaveBeenCalledTimes(1);
  });
});
