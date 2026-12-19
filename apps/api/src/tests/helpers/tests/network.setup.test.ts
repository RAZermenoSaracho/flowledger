import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { guardedFetch } from "../network.setup.js";

describe("network guard", () => {
  it("is installed as the global fetch", () => {
    expect(globalThis.fetch).toBe(guardedFetch);
  });

  it("rejects an external host with an error naming it", async () => {
    await expect(fetch("https://example.com/data")).rejects.toThrow(/example\.com/);
  });

  it("rejects an unknown path on a stubbed host", async () => {
    await expect(fetch("https://api.frankfurter.app/other")).rejects.toThrow(/api\.frankfurter\.app/);
    await expect(fetch("https://api.binance.com/api/v3/other")).rejects.toThrow(/api\.binance\.com/);
  });

  it("answers the Frankfurter and Binance endpoints", async () => {
    const currencies = await (await fetch("https://api.frankfurter.app/currencies")).json();
    expect(currencies).toHaveProperty("EUR");
    const latest = await (await fetch("https://api.frankfurter.app/latest?from=USD&to=EUR")).json();
    expect(latest).toMatchObject({ rates: { EUR: expect.any(Number) } });
    const tickers = (await (await fetch("https://api.binance.com/api/v3/ticker/price")).json()) as Array<{ symbol: string }>;
    expect(tickers.map((t) => t.symbol)).toContain("BTCUSDT");
  });

  describe("loopback", () => {
    let server: Server;
    let port: number;
    beforeAll(async () => {
      server = createServer((_req, res) => res.end("ok"));
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      port = (server.address() as AddressInfo).port;
    });
    afterAll(() => {
      server.close();
    });

    it("passes through to the real network stack", async () => {
      const response = await fetch(`http://127.0.0.1:${port}/`);
      expect(await response.text()).toBe("ok");
    });
  });

  describe("restoration", () => {
    it("lets a test replace fetch", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("stub")));
      expect(await (await fetch("https://example.com")).text()).toBe("stub");
    });

    it("restores the guard for the next test after stubGlobal", () => {
      vi.unstubAllGlobals();
      expect(globalThis.fetch).toBe(guardedFetch);
    });

    it("re-installs the guard after a direct assignment", () => {
      globalThis.fetch = vi.fn() as unknown as typeof fetch;
    });

    it("has the guard back after the direct assignment", () => {
      expect(globalThis.fetch).toBe(guardedFetch);
    });
  });
});
