import { describe, expect, it } from "vitest";
import { Lru } from "./lru";
import { coveragePathLoss, type RadialSamples } from "./coverage";
import { pathLossInBackground } from "../calculators/pathLossPool";
import { spotMargins, spotSamples, coverageAt } from "./cotm";

describe("Lru", () => {
  it("forgets the least recently used past its limit", () => {
    const c = new Lru<string, number>(2);
    c.set("a", 1);
    c.set("b", 2);
    c.get("a");
    c.set("c", 3);
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")).toBe(1);
    expect(c.get("c")).toBe(3);
    expect(c.size).toBe(2);
  });
});

describe("pathLossInBackground", () => {
  const samples = {
    stepM: 250,
    elevations: Array.from({ length: 13 }, (_, r) => Float32Array.from({ length: 41 }, (_, k) => 200 + 50 * Math.sin(k / 5 + r))),
  } as RadialSamples;

  it("gives the same answer as on the page's thread (no workers here)", async () => {
    const model = { climate: 5, ground: "average", polarization: "vertical", reliability: 50, confidence: 50 } as never;
    expect(await pathLossInBackground(samples, 150e6, 10, 2, model)).toEqual(coveragePathLoss(samples, 150e6, 10, 2, model));
  });
});

describe("COTM spot halves", () => {
  it("match coverageAt", () => {
    const r = {
      freqHz: 150e6, vehicleHeightM: 2, stationHeightM: 10,
      vehicle: { txPowerDbm: 37, cableLossDb: 1, gainDbi: 0, sensitivityDbm: -110 },
      station: { txPowerDbm: 40, cableLossDb: 2, gainDbi: 3, sensitivityDbm: -112 },
    } as never;
    const sample = (p: { lat: number; lon: number }) => 100 + 1000 * Math.abs(Math.sin(p.lat * 50 + p.lon * 30));
    const at = { lat: 35, lon: -80 };
    const spot = spotSamples(at, 5000, { radials: 8, steps: 20 }, sample, r);
    const halves = spotMargins(100, spot.samples, coveragePathLoss(spot.samples, 150e6, spot.txHeightM, spot.rxHeightM, spot.model), r);
    expect(halves).toEqual(coverageAt(at, 100, 5000, { radials: 8, steps: 20 }, sample, r));
  });
});
