import { describe, expect, it } from "vitest";
import { forecastSsn, planYear } from "./sunspots";
import { hfPlanMonth, monthsAhead } from "./hfData";

describe("Sunspot forecast", () => {
  it("reads NOAA's table and holds the ends", () => {
    expect(forecastSsn(2026, 6)).toBe(75);
    expect(forecastSsn(2026, 12)).toBe(65);
    expect(forecastSsn(2027, 6)).toBe(57);
    expect(forecastSsn(2020, 1)).toBe(75);
    expect(forecastSsn(2035, 1)).toBe(1);
  });
  it("plans a month that has passed for next year", () => {
    const now = new Date(2026, 11, 5);
    expect(planYear(12, now)).toBe(2026);
    expect(planYear(1, now)).toBe(2027);
    expect(planYear(11, now)).toBe(2027);
  });
});

describe("HF data months", () => {
  it("counts months ahead across the year end", () => {
    expect(monthsAhead(3, new Date(2026, 11, 5))).toEqual([12, 1, 2]);
  });
  it("reads the planner's month only when both stations are placed", () => {
    const plan = (v: object) => () => JSON.stringify(v);
    expect(hfPlanMonth(plan({ a: { lat: 1, lon: 1 }, b: { lat: 2, lon: 2 }, fields: { month: "6" } }))).toBe(6);
    expect(hfPlanMonth(plan({ a: { lat: 1, lon: 1 }, fields: { month: "6" } }))).toBeUndefined();
    expect(hfPlanMonth(() => "not json")).toBeUndefined();
  });
});
