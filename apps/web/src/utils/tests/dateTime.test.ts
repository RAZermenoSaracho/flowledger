import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activeTimeZone,
  filterBoundInstant,
  formatInputTimeZone,
  formatTransactionTimeZone,
  setProfileTimeZone,
  formatFilterValue,
  formatTransactionDate,
  formatValuationTime,
  localDayStartInstant,
  transactionDateInputValue,
  transactionDateNowInputValue,
  transactionDateRequestValue
} from "../dateTime";

const ZONES = [
  "America/Mexico_City",
  "Pacific/Kiritimati",
  "America/Los_Angeles"
] as const;
const originalTz = process.env.TZ;

function useZone(zone: string) {
  process.env.TZ = zone;
}

function dateTimeIn(zone: string, iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    timeZone: zone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

afterEach(() => {
  vi.useRealTimers();
  setProfileTimeZone(null);
  process.env.TZ = originalTz;
});

describe.each(ZONES)("formatValuationTime in %s", (zone) => {
  it("formats YYYY/MM/DD HH:mm (24-hour) in the device timezone", () => {
    useZone(zone);
    const iso = "2026-11-06T03:00:00.000Z";
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
      }).formatToParts(new Date(iso)).map((part) => [part.type, part.value])
    );
    expect(formatValuationTime(iso)).toBe(`${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`);
  });
});

describe.each(ZONES)("formatTransactionDate in %s", (zone) => {
  it("shows date and time for a timed transaction", () => {
    useZone(zone);
    const date = "2026-11-06T03:00:00.000Z";
    expect(formatTransactionDate({ date })).toBe(dateTimeIn(zone, date));
  });

  it("shows the time for every instant, including UTC noon and midnight", () => {
    useZone(zone);
    for (const date of ["2026-06-04T12:00:00.000Z", "2026-06-04T00:00:00.000Z"]) {
      expect(formatTransactionDate({ date })).toBe(dateTimeIn(zone, date));
    }
  });
});

describe("formatTransactionDate across zones", () => {
  it("shows the previous local evening at UTC-6 and the next local afternoon at UTC+14", () => {
    const date = "2026-11-06T03:00:00.000Z";
    useZone("America/Mexico_City");
    const west = formatTransactionDate({ date });
    useZone("Pacific/Kiritimati");
    const east = formatTransactionDate({ date });
    expect(west).not.toBe(east);
    expect(west).toBe(dateTimeIn("America/Mexico_City", date));
    expect(east).toBe(dateTimeIn("Pacific/Kiritimati", date));
  });
});

describe.each(ZONES)("transactionDateInputValue in %s", (zone) => {
  it("is the local date and minute of the instant", () => {
    useZone(zone);
    const expected = {
      "America/Mexico_City": "2026-05-31T15:33",
      "Pacific/Kiritimati": "2026-06-01T11:33",
      "America/Los_Angeles": "2026-05-31T14:33"
    }[zone];
    expect(
      transactionDateInputValue({ date: "2026-05-31T21:33:15.979Z" })
    ).toBe(expected);
  });
});

describe("transactionDateNowInputValue", () => {
  it("is the current local time, which differs from UTC at UTC-6", () => {
    useZone("America/Mexico_City");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-06T03:00:00.000Z"));
    expect(transactionDateNowInputValue()).toBe("2026-11-05T21:00");
  });
});

describe("transactionDateRequestValue with an original", () => {
  const original = { date: "2026-05-31T21:33:15.979Z" };

  it("returns undefined when the value matches the prefill", () => {
    useZone("America/Mexico_City");
    expect(
      transactionDateRequestValue("2026-05-31T15:33", original)
    ).toBeUndefined();
  });

  it("returns undefined when the value is changed and then restored", () => {
    useZone("America/Mexico_City");
    expect(
      transactionDateRequestValue("2026-06-02T15:33", original)
    ).toBeDefined();
    expect(
      transactionDateRequestValue(transactionDateInputValue(original), original)
    ).toBeUndefined();
  });

  it("keeps the local time and sub-minute precision when only the date changes", () => {
    useZone("America/Mexico_City");
    expect(transactionDateRequestValue("2026-06-02T15:33", original)).toBe(
      "2026-06-02T21:33:15.979Z"
    );
  });

  it("keeps the local date and sub-minute precision when only the time changes", () => {
    useZone("America/Mexico_City");
    expect(transactionDateRequestValue("2026-05-31T16:45", original)).toBe(
      "2026-05-31T22:45:15.979Z"
    );
  });

  it("keeps the local time of day when the date moves across a DST change", () => {
    useZone("America/Los_Angeles");
    const stored = { date: "2026-03-07T17:00:00.000Z" };
    expect(transactionDateInputValue(stored)).toBe("2026-03-07T09:00");
    expect(transactionDateRequestValue("2026-03-09T09:00", stored)).toBe(
      "2026-03-09T16:00:00.000Z"
    );
  });
});

describe("transactionDateRequestValue without an original", () => {
  it("converts the local entry to a UTC instant", () => {
    useZone("America/Mexico_City");
    expect(transactionDateRequestValue("2026-11-05T14:30")).toBe(
      "2026-11-05T20:30:00.000Z"
    );
  });

  it("converts at a positive offset", () => {
    useZone("Pacific/Kiritimati");
    expect(transactionDateRequestValue("2026-11-05T14:30")).toBe(
      "2026-11-05T00:30:00.000Z"
    );
  });
});

describe("localDayStartInstant", () => {
  it("starts a Kiritimati day (UTC+14) on the previous UTC day", () => {
    useZone("Pacific/Kiritimati");
    expect(localDayStartInstant("2026-11-05")).toBe("2026-11-04T10:00:00.000Z");
    expect(localDayStartInstant("2026-11-05", 1)).toBe(
      "2026-11-05T10:00:00.000Z"
    );
  });

  it("handles the 23-hour spring-forward day in Los Angeles", () => {
    useZone("America/Los_Angeles");
    expect(localDayStartInstant("2026-03-08")).toBe("2026-03-08T08:00:00.000Z");
    expect(localDayStartInstant("2026-03-08", 1)).toBe(
      "2026-03-09T07:00:00.000Z"
    );
  });

  it("handles the 25-hour fall-back day in Los Angeles", () => {
    useZone("America/Los_Angeles");
    expect(localDayStartInstant("2026-11-01")).toBe("2026-11-01T07:00:00.000Z");
    expect(localDayStartInstant("2026-11-01", 1)).toBe(
      "2026-11-02T08:00:00.000Z"
    );
  });

  it("rolls over month and year ends", () => {
    useZone("America/Mexico_City");
    expect(localDayStartInstant("2026-01-31", 1)).toBe(
      "2026-02-01T06:00:00.000Z"
    );
    expect(localDayStartInstant("2026-12-31", 1)).toBe(
      "2027-01-01T06:00:00.000Z"
    );
  });
});

describe("filterBoundInstant", () => {
  it.each([
    ["America/Mexico_City", "2026-11-05", "lower", "2026-11-05T06:00:00.000Z"],
    ["America/Mexico_City", "2026-11-05", "upper", "2026-11-06T06:00:00.000Z"],
    [
      "America/Mexico_City",
      "2026-11-05T14:30",
      "lower",
      "2026-11-05T20:30:00.000Z"
    ],
    [
      "America/Mexico_City",
      "2026-11-05T14:30",
      "upper",
      "2026-11-05T20:31:00.000Z"
    ],
    [
      "America/Mexico_City",
      "2026-11-06T08:00",
      "upper",
      "2026-11-06T14:01:00.000Z"
    ],
    ["Pacific/Kiritimati", "2026-11-05", "lower", "2026-11-04T10:00:00.000Z"],
    ["Pacific/Kiritimati", "2026-11-05", "upper", "2026-11-05T10:00:00.000Z"],
    ["America/Los_Angeles", "2026-03-08", "lower", "2026-03-08T08:00:00.000Z"],
    ["America/Los_Angeles", "2026-03-08", "upper", "2026-03-09T07:00:00.000Z"],
    ["America/Los_Angeles", "2026-11-01", "lower", "2026-11-01T07:00:00.000Z"],
    ["America/Los_Angeles", "2026-11-01", "upper", "2026-11-02T08:00:00.000Z"],
    [
      "America/Los_Angeles",
      "2026-03-08T01:59",
      "upper",
      "2026-03-08T10:00:00.000Z"
    ]
  ] as const)("%s %s %s -> %s", (zone, value, bound, expected) => {
    useZone(zone);
    expect(filterBoundInstant(value, bound)).toBe(expected);
  });
});

describe("filterBoundInstant for a bare day versus the filter input's default times", () => {
  it.each([...ZONES, "UTC"])(
    "%s: a bare day maps to the same instants as 00:00 and 23:59",
    (zone) => {
      useZone(zone);
      for (const day of ["2026-03-08", "2026-11-01", "2026-11-05"]) {
        expect(filterBoundInstant(day, "lower")).toBe(
          filterBoundInstant(`${day}T00:00`, "lower")
        );
        expect(filterBoundInstant(day, "upper")).toBe(
          filterBoundInstant(`${day}T23:59`, "upper")
        );
      }
    }
  );
});

describe("formatFilterValue", () => {
  it("shows the date alone for a day value", () => {
    useZone("America/Mexico_City");
    expect(formatFilterValue("2026-11-05")).toBe(
      new Date(2026, 10, 5).toLocaleDateString()
    );
  });

  it("shows date and time for a time value in en-US", () => {
    useZone("America/Mexico_City");
    expect(formatFilterValue("2026-11-05T14:30")).toBe("11/5/2026, 2:30 PM");
  });
});

describe("profile time zone precedence", () => {
  it("uses the device zone until a profile zone is set, then the profile zone", () => {
    useZone("America/Mexico_City");
    expect(activeTimeZone()).toBe("America/Mexico_City");
    setProfileTimeZone("Pacific/Tongatapu");
    expect(activeTimeZone()).toBe("Pacific/Tongatapu");
    setProfileTimeZone(null);
    expect(activeTimeZone()).toBe("America/Mexico_City");
  });

  it("enters, converts and displays in the profile zone, not the device zone", () => {
    useZone("America/Mexico_City");
    setProfileTimeZone("Pacific/Tongatapu");
    const stored = { date: "2026-11-05T23:30:00.000Z" };
    expect(transactionDateInputValue(stored)).toBe("2026-11-06T12:30");
    expect(transactionDateRequestValue("2026-11-06T12:30")).toBe("2026-11-05T23:30:00.000Z");
    expect(formatTransactionDate(stored)).toBe(dateTimeIn("Pacific/Tongatapu", stored.date));
    expect(localDayStartInstant("2026-11-06")).toBe("2026-11-05T11:00:00.000Z");
    expect(filterBoundInstant("2026-11-06T12:30", "lower")).toBe("2026-11-05T23:30:00.000Z");
  });

  it("puts a first-of-month entry in the right month in UTC-6", () => {
    useZone("UTC");
    setProfileTimeZone("America/Mexico_City");
    const request = transactionDateRequestValue("2026-11-01T00:30") as string;
    expect(request).toBe("2026-11-01T06:30:00.000Z");
    expect(transactionDateInputValue({ date: request }).slice(0, 7)).toBe("2026-11");
  });
});

describe("zone indicator", () => {
  it("labels the active zone at the instant", () => {
    setProfileTimeZone("UTC");
    expect(formatTransactionTimeZone("2026-11-05T12:00:00.000Z")).toMatch(/UTC|GMT/);
    setProfileTimeZone("Pacific/Tongatapu");
    expect(formatTransactionTimeZone("2026-11-05T12:00:00.000Z")).toBe("GMT+13");
  });

  it("falls back to now for an empty or partial input value", () => {
    setProfileTimeZone("Pacific/Tongatapu");
    expect(formatInputTimeZone("")).toBe("GMT+13");
    expect(formatInputTimeZone("2026-11-05T12:00")).toBe("GMT+13");
  });
});
