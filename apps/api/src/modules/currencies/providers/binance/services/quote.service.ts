import { prisma } from "../../../../../db/prisma.js";
import { describeError } from "../../../../../utils/describeError.js";
import { getBinanceTickerFetchedAt } from "../binance.client.js";
import type { CryptoQuote } from "../types/binance.types.js";
import { getCryptoUsdtPrice } from "./read.service.js";

// Rows share the `SecurityQuote` cache. A listed security's exchange is a 4-character MIC, so it can never be this.
const EXCHANGE = "BINANCE";
const storedAt = new Map<string, number>();

async function store(code: string, price: number, fetchedAt: Date) {
  try {
    const data = { currency: "USDT", price, quotedAt: fetchedAt, checkedAt: fetchedAt };
    await prisma.securityQuote.upsert({
      where: { symbol_exchange: { symbol: code, exchange: EXCHANGE } },
      create: { symbol: code, exchange: EXCHANGE, ...data },
      update: data
    });
  } catch (error) {
    console.error("Failed to store a Binance price:", describeError(error));
  }
}

/**
 * A crypto asset's USDT price with the time it was fetched, or `null` when Binance publishes none. Each fetched price that is
 * used is stored in the background, and the stored one answers, with its own time, when no price list could be loaded
 * (after a restart during an outage). Throws when neither exists. USDT and USD are 1 with no time.
 */
export async function getCryptoUsdtQuote(code: string): Promise<CryptoQuote | null> {
  let price: number | null;
  try {
    price = await getCryptoUsdtPrice(code);
  } catch (error) {
    const row = await prisma.securityQuote
      .findUnique({ where: { symbol_exchange: { symbol: code, exchange: EXCHANGE } } })
      .catch(() => null);
    if (!row?.price || !row.checkedAt) throw error;
    return { price: Number(row.price), fetchedAt: row.checkedAt };
  }
  if (price === null) return null;
  if (code === "USDT" || code === "USD") return { price, fetchedAt: null };

  const fetchedAt = getBinanceTickerFetchedAt();
  if (fetchedAt && storedAt.get(code) !== fetchedAt.getTime()) {
    storedAt.set(code, fetchedAt.getTime());
    void store(code, price, fetchedAt);
  }
  return { price, fetchedAt };
}
