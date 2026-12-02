import { describe, expect, it } from "vitest";
import { coverageAt, hearingRuns, hearingStations, routeLink, routeRuns, routeShares, stationSpots, type CotmRadios, type RatedSpot } from "./cotm";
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
    const steps = routeLink(sampleRoute(route, 2000), [{ lat: 33, lon: -80.01 }], radios(), () => Array(30).fill(0));
    expect(steps[0].quality).toBe("good");
    expect(steps.at(-1)!.marginDb).toBeLessThan(steps[0].marginDb);
  });

  it("rates each step by the best station, and keeps each station's own link", () => {
    const route = [
      { lat: 33, lon: -80 },
      { lat: 33.5, lon: -80 },
    ];
    const stations = [
      { lat: 33, lon: -80.01 },
      { lat: 33.5, lon: -80.01 },
    ];
    const steps = routeLink(sampleRoute(route, 2000), stations, radios(), () => Array(30).fill(0));
    expect(steps[0].station).toBe(0);
    expect(steps.at(-1)!.station).toBe(1);
    expect(steps.at(-1)!.quality).toBe("good");
    for (const s of steps) expect(s.marginDb).toBe(Math.max(...s.margins));
    expect(stationSpots(steps, 0, 10)[0].quality).toBe("good");
    expect(stationSpots(steps, 1, 10).at(-1)!.quality).toBe("good");
    expect(hearingStations(steps[0], 10)).toContain(0);
    const runs = hearingRuns(steps, 10);
    expect(runs[0].fromD).toBe(0);
    expect(runs.at(-1)!.toD).toBe(steps.at(-1)!.d);
    expect(runs.at(-1)!.stations).toContain(1);
    // Stretches meet end to end and never repeat the same stations twice running.
    for (let i = 1; i < runs.length; i++) {
      expect(runs[i].fromD).toBe(runs[i - 1].toD);
      expect(runs[i].stations.join()).not.toBe(runs[i - 1].stations.join());
    }
  });

  it("folds short blips into stretches and calls a station that drops out patchy", () => {
    const step = (d: number, margins: number[]) => ({ d, at: { lat: 0, lon: 0 }, marginDb: Math.max(...margins), quality: "good" as const, station: 0, margins, profiles: [] });
    // Station 0 hears 0-400 m with a one-step drop at 200 m; station 1 from 500 m on.
    const steps = [0, 100, 200, 300, 400, 500, 600, 700, 800].map((d) => step(d, [d <= 400 && d !== 200 ? 20 : -5, d >= 500 ? 20 : -5]));
    const raw = hearingRuns(steps, 10);
    expect(raw.length).toBe(4);
    const runs = hearingRuns(steps, 10, 250);
    expect(runs.map((r) => [r.stations, r.patchy])).toEqual([
      [[], [0]],
      [[1], []],
    ]);
    expect(runs[0].toD).toBe(450);
    expect(runs[1].fromD).toBe(450);
  });

  it("uses a station's own radio and height when it has them", () => {
    const route = [
      { lat: 33, lon: -80 },
      { lat: 33.01, lon: -80 },
    ];
    const at = { lat: 33.2, lon: -80 };
    const shared = routeLink(sampleRoute(route, 500), [at], radios(47, 47), () => Array(30).fill(0));
    const own = routeLink(sampleRoute(route, 500), [{ ...at, radio: { ...radios().station, txPowerDbm: 37 } }], radios(47, 47), () => Array(30).fill(0));
    expect(shared[0].marginDb - own[0].marginDb).toBeCloseTo(10, 1);
    const taller = routeLink(sampleRoute(route, 500), [{ ...at, heightM: 30 }], radios(47, 47), () => Array(30).fill(0));
    expect(taller[0].marginDb).toBeGreaterThan(shared[0].marginDb);
  });

  it("rates the link by the weaker radio", () => {
    const route = [
      { lat: 33, lon: -80 },
      { lat: 33.01, lon: -80 },
    ];
    const strong = routeLink(sampleRoute(route, 500), [{ lat: 33.2, lon: -80 }], radios(47, 47), () => Array(30).fill(0));
    const weak = routeLink(sampleRoute(route, 500), [{ lat: 33.2, lon: -80 }], radios(47, 37), () => Array(30).fill(0));
    expect(strong[0].marginDb - weak[0].marginDb).toBeCloseTo(10, 1);
  });

  it("shares the route out by length and draws it in runs", () => {
    const step = (d: number, quality: RatedSpot["quality"]): RatedSpot => ({ d, quality });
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
