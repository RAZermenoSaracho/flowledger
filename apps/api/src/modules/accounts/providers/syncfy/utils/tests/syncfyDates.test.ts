import { describe, expect, it, vi } from "vitest";
import fixtures from "./fixtures/syncfyTransactions.fixture.json" with { type: "json" };

vi.mock("../../../../../../config/env.js", () => ({
  env: { SYNCFY_API_BASE_URL: "https://api.syncfy.test", SYNCFY_DATA_BASE_URL: "https://data.syncfy.test", SYNCFY_API_KEY: "k" }
}));

const { normalizeSyncfyTransaction } = await import("../../syncfy.client.js");
const { isSyncfyDateOnlyPayload, syncfyTransactionInstant } = await import("../syncfyDates.js");

function mapped(payload: Record<string, unknown>, timeZone: string) {
  const normalized = normalizeSyncfyTransaction(payload);
  return syncfyTransactionInstant(normalized, timeZone).toISOString();
}

describe("isSyncfyDateOnlyPayload", () => {
  it("accepts only whole-seconds noon with no extra data", () => {
    expect(isSyncfyDateOnlyPayload(fixtures.dateOnly)).toBe(true);
    expect(isSyncfyDateOnlyPayload(fixtures.genuineTimestamp)).toBe(false);
    expect(isSyncfyDateOnlyPayload(fixtures.noonMilliseconds)).toBe(false);
    expect(isSyncfyDateOnlyPayload(fixtures.noonWithExtra)).toBe(false);
    expect(isSyncfyDateOnlyPayload(null)).toBe(false);
  });
});

describe("isSyncfyDateOnlyPayload empty extra", () => {
  it.each([[null], [undefined], [{}], [[]]])("treats extra %j as empty", (extra) => {
    expect(isSyncfyDateOnlyPayload({ ...fixtures.dateOnly, extra })).toBe(true);
  });
});

describe("syncfyTransactionInstant", () => {
  it("normalizes the provider fact unchanged", () => {
    expect(normalizeSyncfyTransaction(fixtures.dateOnly).transactionDate.toISOString()).toBe("2026-06-04T12:00:00.000Z");
  });

  it.each([
    ["America/Mexico_City", "2026-06-04T18:00:00.000Z"],
    ["UTC", "2026-06-04T12:00:00.000Z"],
    ["Pacific/Tongatapu", "2026-06-03T23:00:00.000Z"]
  ])("maps a date-only payload to local noon in %s", (zone, expected) => {
    expect(mapped(fixtures.dateOnly, zone)).toBe(expected);
  });

  it("keeps local noon across a Los Angeles DST change", () => {
    const march7 = { ...fixtures.dateOnly, dt_transaction: 1772884800 };
    const march8 = { ...fixtures.dateOnly, dt_transaction: 1772971200 };
    expect(mapped(march7, "America/Los_Angeles")).toBe("2026-03-07T20:00:00.000Z");
    expect(mapped(march8, "America/Los_Angeles")).toBe("2026-03-08T19:00:00.000Z");
  });

  it.each(["America/Mexico_City", "UTC", "Pacific/Tongatapu"])("leaves a genuine timestamp unchanged in %s", (zone) => {
    expect(mapped(fixtures.genuineTimestamp, zone)).toBe("2026-06-04T18:00:00.000Z");
  });

  it("leaves noon milliseconds and noon with extra data unchanged", () => {
    expect(mapped(fixtures.noonMilliseconds, "America/Mexico_City")).toBe("2026-06-04T12:00:00.000Z");
    expect(mapped(fixtures.noonWithExtra, "America/Mexico_City")).toBe("2026-06-04T12:00:00.000Z");
  });
});
