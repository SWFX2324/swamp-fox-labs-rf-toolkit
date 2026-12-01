import { describe, expect, it } from "vitest";
import { type Plan, cleanPlan, newNet } from "./plan";
import { hoursText, radioDraw, siteSheet } from "./siteSheet";

function plan(): Plan {
  return {
    name: "P",
    heightUnit: "ft",
    talk: "10",
    usable: "80",
    sites: [
      { id: "a", name: "A", lat: 33, lon: -80, height: "", batteryAh: "20", batteryV: "12", antennas: { v1: "dipole" } },
      { id: "b", name: "B", lat: 33.1, lon: -80, height: "", batteryAh: "", batteryV: "", antennas: {} },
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

  it("works out a site's runtime from its battery and every radio it runs", () => {
    const sh = siteSheet(plan(), "a");
    // Voice: 0.1 × 14.29 + 0.9 × 1; data: 0.1 × 6 + 0.9 × 3.
    const total = 0.1 * (5 / 0.35) + 0.9 + 0.1 * 6 + 0.9 * 3;
    expect(sh.totalW).toBeCloseTo(total);
    expect(sh.usableWh).toBeCloseTo(192);
    expect(sh.hours).toBeCloseTo(192 / total);
    expect(siteSheet(plan(), "b").hours).toBeUndefined();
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
