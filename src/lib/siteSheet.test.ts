import { describe, expect, it } from "vitest";
import { type Plan, cleanPlan, newNet } from "./plan";
import { BB2590_V, CHARGE_HOURS, SUPPLY_EFFICIENCY, hoursText, pickGenerator, radioDraw, siteSheet } from "./siteSheet";

function plan(): Plan {
  return {
    name: "P",
    heightUnit: "ft",
    routes: [],
    sites: [
      { id: "a", name: "A", lat: 33, lon: -80, heights: {}, batteries: "2", batteryAh: "", health: "", antennas: { v1: "dipole" } },
      { id: "b", name: "B", lat: 33.1, lon: -80, heights: {}, batteries: "", batteryAh: "", health: "", antennas: {} },
    ],
    nets: [
      { ...newNet("voice", 1), id: "v1", freq: "146", power: "5", members: ["a", "b"] },
      { ...newNet("data", 2), id: "d1", freq: "915", power: "1", txDraw: "6", rxDraw: "3", members: ["a"] },
    ],
  };
}

describe("site sheets", () => {
  it("estimates draw high where the radio's figures aren't entered", () => {
    const d = radioDraw(plan().nets[0])!;
    expect(d.txW).toBeCloseTo(5 / 0.35);
    expect(d.rxW).toBe(1);
    expect(d.txEstimated).toBe(true);
    expect(radioDraw(plan().nets[1])).toMatchObject({ txW: 6, rxW: 3, txEstimated: false, rxEstimated: false });
  });

  it("works out runtime from the BB-2590s, their health and every radio at the duty cycle", () => {
    const sh = siteSheet(plan(), "a");
    // Voice: 0.1 × 14.29 + 0.9 × 1; data: 0.1 × 6 + 0.9 × 3.
    const total = 0.1 * (5 / 0.35) + 0.9 + 0.1 * 6 + 0.9 * 3;
    expect(sh.totalW).toBeCloseTo(total);
    // Two batteries of 15 Ah at 14.4 V, 80% health: 345.6 Wh.
    expect(sh.usableWh).toBeCloseTo(2 * 15 * 14.4 * 0.8);
    expect(sh.hours).toBeCloseTo((2 * 15 * 14.4 * 0.8) / total);
    expect(siteSheet(plan(), "b").hours).toBeUndefined();
  });

  it("sizes a generator for every radio keying at once plus recharging", () => {
    const sh = siteSheet(plan(), "a");
    const charge = (2 * 15 * BB2590_V) / CHARGE_HOURS / SUPPLY_EFFICIENCY;
    expect(sh.peakW).toBeCloseTo(5 / 0.35 + 6);
    expect(sh.generator).toMatchObject({ kw: 1, count: 1 });
    expect(sh.generator!.loadW).toBeCloseTo((5 / 0.35 + 6) / SUPPLY_EFFICIENCY + charge);
    expect(pickGenerator(800)).toMatchObject({ kw: 1 });
    expect(pickGenerator(801)).toMatchObject({ kw: 2 });
    expect(pickGenerator(100_000)).toMatchObject({ kw: 60, count: 3 });
  });

  it("cuts the site's antenna for each net at the net's frequency", () => {
    const voice = siteSheet(plan(), "a").radios[0];
    expect(voice.antenna?.design.id).toBe("dipole");
    // A half-wave dipole at 146 MHz: 468 / 146 ft overall.
    expect(voice.antenna!.lengths[1].lengthM / 0.3048).toBeCloseTo(468 / 146, 1);
    expect(siteSheet(plan(), "a").radios[1].antenna).toBeUndefined();
  });

  it("keeps only real antenna designs when reading a plan back", () => {
    const raw = JSON.parse(JSON.stringify(plan()));
    raw.sites[0].antennas = { v1: "dipole", d1: "bogus", "<x>": "dipole" };
    expect(cleanPlan(raw).sites[0].antennas).toEqual({ v1: "dipole" });
  });

  it("rounds runtime down", () => {
    expect(hoursText(0.5)).toBe("30 min");
    expect(hoursText(9.99)).toBe("9.9 h");
    expect(hoursText(30.9)).toBe("30 h");
    expect(hoursText(100)).toBe("4 days");
  });
});
