import { describe, expect, it } from "vitest";
import { distanceBetweenM } from "./geo";
import { coveragePositions, pointAlong, projectOnRoute, routeLengthM, sampleRoute } from "./route";

// About 11.1 km north, then about 9.3 km east.
const route = [
  { lat: 33, lon: -80 },
  { lat: 33.1, lon: -80 },
  { lat: 33.1, lon: -79.9 },
];

describe("routes", () => {
  it("measures and walks the route", () => {
    const len = routeLengthM(route);
    expect(len).toBeCloseTo(distanceBetweenM(route[0], route[1]) + distanceBetweenM(route[1], route[2]), 0);
    expect(pointAlong(route, 0)).toEqual(route[0]);
    expect(pointAlong(route, len + 100)).toEqual(route[2]);
    const mid = pointAlong(route, distanceBetweenM(route[0], route[1]) / 2);
    expect(mid.lat).toBeCloseTo(33.05, 3);
  });

  it("snaps a point onto the route", () => {
    const p = projectOnRoute(route, { lat: 33.05, lon: -80.01 });
    expect(p.at.lon).toBeCloseTo(-80, 6);
    expect(p.at.lat).toBeCloseTo(33.05, 4);
    expect(p.offM).toBeGreaterThan(800);
    expect(p.offM).toBeLessThan(1000);
  });

  it("samples evenly, ends included", () => {
    const s = sampleRoute(route, 1000);
    expect(s[0].d).toBe(0);
    expect(s.at(-1)!.at).toEqual(route[2]);
    expect(s.length).toBe(Math.ceil(routeLengthM(route) / 1000) + 1);
  });

  it("puts coverage at the ends, each checkpoint and steps between", () => {
    const len = routeLengthM(route);
    const at = coveragePositions(route, [5000, 12345], 10);
    expect(at[0]).toBe(0);
    expect(at.at(-1)).toBe(Math.round(len));
    expect(at).toContain(5000);
    expect(at).toContain(12345);
    expect(at.length).toBeLessThanOrEqual(10);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});
