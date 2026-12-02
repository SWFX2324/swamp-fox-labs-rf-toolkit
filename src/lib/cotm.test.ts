import { describe, expect, it } from "vitest";
import { coverageAt, routeLink, routeRuns, routeShares, type CotmRadios, type RouteStep } from "./cotm";
import { sampleRoute } from "./route";

const radios = (vehicleDbm = 47, stationDbm = 47): CotmRadios => ({
  freqHz: 150e6,
  vehicle: { txPowerDbm: vehicleDbm, gainDbi: 0, cableLossDb: 1, sensitivityDbm: -110 },
  station: { txPowerDbm: stationDbm, gainDbi: 0, cableLossDb: 1, sensitivityDbm: -110 },
  vehicleHeightM: 2,
  stationHeightM: 10,
  fadeMarginDb: 10,
});

describe("comms on the move", () => {
  it("rates each step to the site, getting worse with distance on flat ground", () => {
    const route = [
      { lat: 33, lon: -80 },
      { lat: 33.5, lon: -80 },
    ];
    const steps = routeLink(sampleRoute(route, 2000), { lat: 33, lon: -80.01 }, radios(), () => Array(30).fill(0));
    expect(steps[0].quality).toBe("good");
    expect(steps.at(-1)!.marginDb).toBeLessThan(steps[0].marginDb);
  });

  it("rates the link by the weaker radio", () => {
    const route = [
      { lat: 33, lon: -80 },
      { lat: 33.01, lon: -80 },
    ];
    const strong = routeLink(sampleRoute(route, 500), { lat: 33.2, lon: -80 }, radios(47, 47), () => Array(30).fill(0));
    const weak = routeLink(sampleRoute(route, 500), { lat: 33.2, lon: -80 }, radios(47, 37), () => Array(30).fill(0));
    expect(strong[0].marginDb - weak[0].marginDb).toBeCloseTo(10, 1);
  });

  it("shares the route out by length and draws it in runs", () => {
    const step = (d: number, quality: RouteStep["quality"]): RouteStep => ({ d, at: { lat: 0, lon: 0 }, marginDb: 0, quality });
    const steps = [step(0, "good"), step(100, "good"), step(200, "fail"), step(300, "fail"), step(400, "good")];
    const sh = routeShares(steps);
    expect(sh.good).toBeCloseTo(0.5);
    expect(sh.fail).toBeCloseTo(0.5);
    expect(routeRuns(steps)).toEqual([
      { quality: "good", from: 0, to: 1 },
      { quality: "fail", from: 1, to: 3 },
      { quality: "good", from: 3, to: 4 },
    ]);
  });

  it("works out coverage at a spot for the weaker way", () => {
    const flat = () => 0;
    const a = coverageAt({ lat: 33, lon: -80 }, 0, 5000, { radials: 8, steps: 10 }, flat, radios(47, 47));
    const b = coverageAt({ lat: 33, lon: -80 }, 0, 5000, { radials: 8, steps: 10 }, flat, radios(47, 37));
    expect(a.margins.length).toBe(8);
    expect(a.margins[0][5] - b.margins[0][5]).toBeCloseTo(10, 3);
    expect(a.margins[0][1]).toBeGreaterThan(a.margins[0][10]);
  });
});
