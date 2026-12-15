import { describe, expect, it } from "vitest";
import { ACCOUNT_TYPES } from "@flowledger/shared";
import {
  formatDateTime,
  formatStatus,
  getAccountTypeLabel
} from "../accountDisplay";

describe("formatDateTime", () => {
  it("formats a valid ISO timestamp", () => {
    expect(formatDateTime("2024-01-15T10:30:00.000Z")).toMatch(/2024/);
  });

  it("returns 'Never' for null/undefined", () => {
    expect(formatDateTime(null)).toBe("Never");
    expect(formatDateTime(undefined)).toBe("Never");
  });

  it("returns 'Never' for an empty string", () => {
    expect(formatDateTime("")).toBe("Never");
  });

  it("returns 'Unknown' for an unparseable value", () => {
    expect(formatDateTime("not-a-date")).toBe("Unknown");
  });
});

describe("formatStatus", () => {
  it("capitalizes and replaces every underscore", () => {
    expect(formatStatus("pending_manual_review")).toBe("Pending manual review");
  });

  it("returns 'Unknown' for null/undefined/empty", () => {
    expect(formatStatus(null)).toBe("Unknown");
    expect(formatStatus(undefined)).toBe("Unknown");
    expect(formatStatus("")).toBe("Unknown");
  });

  it("capitalizes a value with no underscore", () => {
    expect(formatStatus("active")).toBe("Active");
  });
});

describe("getAccountTypeLabel", () => {
  it("labels credit_card as 'Credit'", () => {
    expect(getAccountTypeLabel("credit_card")).toBe("Credit");
  });

  it("labels every account type without the raw enum", () => {
    for (const type of ACCOUNT_TYPES) {
      const label = getAccountTypeLabel(type);
      expect(label).toBeTruthy();
      expect(label).not.toContain("_");
    }
  });

  it("labels crypto as Crypto", () => {
    expect(getAccountTypeLabel("crypto")).toBe("Crypto");
  });

  it("labels checking as checking / debit", () => {
    expect(getAccountTypeLabel("checking")).toBe("Checking / debit");
  });
});
