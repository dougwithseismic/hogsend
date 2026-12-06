import { describe, expect, it } from "vitest";
import {
  formatAmountWithCode,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatDuration,
  formatDurationObject,
  formatNumber,
  formatPercent,
  truncate,
} from "../lib/format";

describe("Studio format helpers", () => {
  it("handles null, undefined, and NaN gracefully", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("not-a-date")).toBe("—");
    expect(formatDateTime(undefined)).toBe("—");
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(Number.NaN)).toBe("—");
    expect(formatNumber(undefined)).toBe("—");
    expect(formatDuration(null)).toBe("—");
  });

  it("formats percentages, durations, currencies, and truncation", () => {
    expect(formatPercent(0.3245)).toBe("32.5%");
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(125)).toBe("2m");
    expect(formatDuration(3660)).toBe("1h 1m");
    expect(formatDuration(90000)).toBe("1d 1h");
    expect(formatDurationObject({ hours: 48 })).toBe("2d");
    expect(formatDurationObject({})).toBeNull();
    expect(formatAmountWithCode(5000, "USD")).toContain("USD");
    expect(formatAmountWithCode(42, null)).toContain("(no currency)");
    expect(formatCurrency(120, "INVALID_CODE")).toBe("120");
    expect(truncate("hello world", 5)).toBe("hell…");
    expect(truncate("hi", 5)).toBe("hi");
  });
});
