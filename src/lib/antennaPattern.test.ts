import { describe, expect, it } from "vitest";
import { pattern3d, segmentsField, toDb, wireField } from "./antennaPattern";

describe("wire patterns", () => {
  it("a half-wave dipole peaks broadside with nulls off its ends", () => {
    expect(wireField(0.5, 90)).toBeCloseTo(1, 6);
    expect(wireField(0.5, 0)).toBe(0);
    // Half-power beamwidth of a half-wave dipole is about 78°: −3 dB near 51° from the axis.
    expect(toDb(wireField(0.5, 51))).toBeCloseTo(-3, 0);
  });

  it("a full-wave dipole has a narrower broadside lobe", () => {
    const half = wireField(0.5, 60) / wireField(0.5, 90);
    const full = wireField(1, 60) / wireField(1, 90);
    expect(full).toBeLessThan(half);
  });
});

describe("pattern3d", () => {
  it("matches the plotted views", () => {
    const d = pattern3d("dipole")!;
    // Broadside to the wire (along y) is the peak; off the end (along x) is a null.
    expect(d(90, 90)).toBeCloseTo(1, 6);
    expect(d(90, 0)).toBeCloseTo(0, 6);
    // Straight up from a horizontal wire is broadside too.
    expect(d(0, 0)).toBeCloseTo(1, 6);
    const gp = pattern3d("groundplane")!;
    expect(gp(90, 37)).toBeCloseTo(gp(90, 200), 9);
    expect(gp(120, 0)).toBe(0);
    const loop = pattern3d("loop")!;
    expect(loop(90, 90)).toBeGreaterThan(loop(0, 90));
    expect(pattern3d("coaxstub")).toBeUndefined();
  });
});

describe("segmentsField", () => {
  it("matches the dipole formula for a straight half wave", () => {
    const dipole = [{ a: [-0.25, 0, 0] as [number, number, number], b: [0.25, 0, 0] as [number, number, number], current: (u: number): [number, number] => [Math.sin(Math.PI * Math.min(u, 1 - u)), 0] }];
    const ratio = segmentsField(dipole, 90, 90, 400) / wireField(0.5, 90);
    for (const a of [30, 50, 70]) expect(segmentsField(dipole, 90, 90 - a, 400) / wireField(0.5, 90 - a)).toBeCloseTo(ratio, 2);
  });

  it("an inverted V fills in the dipole's end nulls", () => {
    const v = pattern3d("invertedv")!;
    expect(v(90, 0) / v(90, 90)).toBeGreaterThan(0.2);
  });

  it("a terminated long wire points toward its far end; one with a tuner doesn't", () => {
    const peakToward = (id: string, sign: number) => {
      const f = pattern3d(id)!;
      let m = 0;
      for (let p = sign > 0 ? -89 : 91; p < (sign > 0 ? 90 : 270); p++) m = Math.max(m, f(90, p));
      return m;
    };
    expect(peakToward("sloper-terminated", 1) / peakToward("sloper-terminated", -1)).toBeGreaterThan(3);
    expect(peakToward("sloper-tuner", 1) / peakToward("sloper-tuner", -1)).toBeCloseTo(1, 1);
  });
});

describe("every design", () => {
  it("has a 3D pattern except the coax stub", () => {
    for (const id of ["dipole", "invertedv", "fullwave", "efhw", "sloper-terminated", "sloper-tuner", "groundplane", "jungle292", "fiveeighths", "loop", "jpole"]) {
      const f = pattern3d(id)!;
      let peak = 0;
      for (let t = 0; t <= 180; t += 5) for (let p = 0; p < 360; p += 10) peak = Math.max(peak, f(t, p));
      expect(peak).toBeGreaterThan(0);
    }
  });
});
