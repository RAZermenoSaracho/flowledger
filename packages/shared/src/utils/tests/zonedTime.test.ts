import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateOf,
  resolveDateBound,
  resolveDateInput,
  startOfLocalDay,
  zonedLocalToUtc
} from "../zonedTime.js";

const MX = "America/Mexico_City";
const TONGA = "Pacific/Tongatapu";
const LA = "America/Los_Angeles";

describe("zonedLocalToUtc", () => {
  it("converts wall-clock time across the zone matrix", () => {
    const local = { y: 2026, m: 11, d: 5, hh: 12 };
    expect(zonedLocalToUtc(local, MX).toISOString()).toBe("2026-11-05T18:00:00.000Z");
    expect(zonedLocalToUtc(local, "UTC").toISOString()).toBe("2026-11-05T12:00:00.000Z");
    expect(zonedLocalToUtc(local, TONGA).toISOString()).toBe("2026-11-04T23:00:00.000Z");
    expect(zonedLocalToUtc({ y: 2026, m: 1, d: 5, hh: 12 }, "Pacific/Auckland").toISOString()).toBe(
      "2026-01-04T23:00:00.000Z"
    );
  });

  it("resolves a spring-forward gap forward by the gap length", () => {
    expect(zonedLocalToUtc({ y: 2026, m: 3, d: 8, hh: 2, mm: 30 }, LA).toISOString()).toBe("2026-03-08T10:30:00.000Z");
  });

  it("resolves a fall-back overlap to the earlier instant", () => {
    expect(zonedLocalToUtc({ y: 2026, m: 11, d: 1, hh: 1, mm: 30 }, LA).toISOString()).toBe("2026-11-01T08:30:00.000Z");
  });

  it("keeps local noon on both DST days", () => {
    expect(zonedLocalToUtc({ y: 2026, m: 3, d: 8, hh: 12 }, LA).toISOString()).toBe("2026-03-08T19:00:00.000Z");
    expect(zonedLocalToUtc({ y: 2026, m: 3, d: 7, hh: 12 }, LA).toISOString()).toBe("2026-03-07T20:00:00.000Z");
    expect(zonedLocalToUtc({ y: 2026, m: 11, d: 1, hh: 12 }, LA).toISOString()).toBe("2026-11-01T20:00:00.000Z");
  });

  it("moves the skipped civil day of Pacific/Apia to the next valid noon", () => {
    expect(zonedLocalToUtc({ y: 2011, m: 12, d: 30, hh: 12 }, "Pacific/Apia").toISOString()).toBe(
      "2011-12-30T22:00:00.000Z"
    );
  });
});

describe("startOfLocalDay and localDateOf", () => {
  it("gives 23, 24 and 25 hour days around DST", () => {
    const length = (d: number, m: number) =>
      (startOfLocalDay(addLocalDays({ y: 2026, m, d }, 1), LA).getTime() - startOfLocalDay({ y: 2026, m, d }, LA).getTime()) /
      3_600_000;
    expect(length(8, 3)).toBe(23);
    expect(length(1, 11)).toBe(25);
    expect(length(2, 11)).toBe(24);
  });

  it("reads the local calendar date of an instant", () => {
    const instant = new Date("2026-06-01T03:00:00.000Z");
    expect(localDateOf(instant, MX)).toEqual({ y: 2026, m: 5, d: 31 });
    expect(localDateOf(instant, TONGA)).toEqual({ y: 2026, m: 6, d: 1 });
  });
});

describe("resolveDateInput", () => {
  it("reads a datetime as given", () => {
    expect(resolveDateInput("2026-11-05T14:30:00-06:00", TONGA).toISOString()).toBe("2026-11-05T20:30:00.000Z");
  });

  it("puts a bare date on the first of a month inside that day in UTC-6", () => {
    const stored = resolveDateInput("2026-11-01", MX);
    expect(stored.toISOString()).toBe("2026-11-01T18:00:00.000Z");
    expect(localDateOf(stored, MX)).toEqual({ y: 2026, m: 11, d: 1 });
  });
});

describe("resolveDateBound", () => {
  it("makes a bare day the local day, half open", () => {
    expect(resolveDateBound("2026-11-05", "from", MX).toISOString()).toBe("2026-11-05T06:00:00.000Z");
    expect(resolveDateBound("2026-11-05", "to", MX).toISOString()).toBe("2026-11-06T06:00:00.000Z");
    expect(resolveDateBound("2026-11-05", "to", "UTC").toISOString()).toBe("2026-11-06T00:00:00.000Z");
    expect(resolveDateBound("2026-11-05", "from", TONGA).toISOString()).toBe("2026-11-04T11:00:00.000Z");
  });

  it("covers the short and long DST days", () => {
    expect(resolveDateBound("2026-03-08", "from", LA).toISOString()).toBe("2026-03-08T08:00:00.000Z");
    expect(resolveDateBound("2026-03-08", "to", LA).toISOString()).toBe("2026-03-09T07:00:00.000Z");
    expect(resolveDateBound("2026-11-01", "to", LA).toISOString()).toBe("2026-11-02T08:00:00.000Z");
  });

  it("leaves datetimes unchanged", () => {
    expect(resolveDateBound("2026-11-06T06:00:00.000Z", "to", MX).toISOString()).toBe("2026-11-06T06:00:00.000Z");
  });
});
