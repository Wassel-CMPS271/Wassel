import { describe, expect, it } from "vitest";
import { availabilityOf, formatCount, formatShare, formatSince, formatUptime, perMinute } from "./format";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("formatUptime", () => {
  it.each([
    [0, "less than a minute"],
    [59_999, "less than a minute"],
    [-5 * MIN, "less than a minute"], // this device's clock is behind the backend's
    [Number.NaN, "less than a minute"],
    [90_000, "1 min"],
    [59 * MIN, "59 min"],
    [2 * HOUR, "2 h 0 min"],
    [3 * HOUR + 12 * MIN, "3 h 12 min"],
    [2 * DAY + 4 * HOUR + 5 * MIN, "2 d 4 h"],
  ])("%d ms reads %s", (elapsed, text) => {
    expect(formatUptime(elapsed)).toBe(text);
  });
});

describe("perMinute", () => {
  it.each([
    [1250, 150 * MIN, "8.3"],
    [0, 10 * MIN, "0"],
    [1_234_500, 1000 * MIN, "1,234.5"],
  ])("%d requests over %d ms is %s", (total, elapsed, text) => {
    expect(perMinute(total, elapsed)).toBe(text);
  });

  it.each([59_999, 0, -MIN, Number.NaN, Infinity])("has no rate over %d ms", (elapsed) => {
    expect(perMinute(100, elapsed)).toBeNull();
  });
});

it("groups the thousands of a count", () => {
  expect(formatCount(1250)).toBe("1,250");
  expect(formatCount(96)).toBe("96");
});

describe("formatShare", () => {
  it.each([
    [null, "floor", null],
    [0.996, "floor", "99.6%"],
    [0.99995, "floor", "99.99%"],
    [0.999999, "floor", "99.99%"],
    [1, "floor", "100%"],
    [0.96, "floor", "96%"],
    [0.004, "ceil", "0.4%"],
    [0.00005, "ceil", "0.01%"],
    [0.000001, "ceil", "0.01%"],
    [0.05, "ceil", "5%"],
    [0, "ceil", "0%"],
  ] as const)("%s rounded %s reads %s", (rate, way, text) => {
    expect(formatShare(rate, way)).toBe(text);
  });
});

describe("availabilityOf", () => {
  it("is the share of requests answered without a server error", () => {
    expect(availabilityOf(null)).toBeNull();
    expect(availabilityOf(0.004)).toBeCloseTo(0.996, 10);
  });

  it("never reads 100% when there was an error, whatever the total", () => {
    expect(formatShare(availabilityOf(1 / 20_000), "floor")).toBe("99.99%");
    expect(formatShare(availabilityOf(0), "floor")).toBe("100%");
  });
});

it("writes the start moment in the given zone, with its name", () => {
  const text = formatSince("2026-11-23T06:00:00Z", "Asia/Beirut");

  expect(text).toContain("23 Nov 2026");
  expect(text).toContain("08:00");
  expect(text).toMatch(/EET|GMT\+2/);
});
