import { describe, expect, it } from "vitest";
import { type Plan, MAX_SITES, newNet } from "./plan";
import { compactShareUrl, expandShareHash } from "./planCompress";
import { isEmptyPlan, packPlan, planFromShareHash, planShareHash, unpackPlan, withPresetIds } from "./planShare";
import type { RadioPreset } from "./radioPresets";

const preset = (id: string): RadioPreset => ({ id, name: `Radio ${id}`, rateUnit: "kbps", rates: [{ rate: "100", sens: "-100" }], sharedChannel: true });

function plan(sites = 3): Plan {
  return {
    name: "Shared",
    heightUnit: "ft",
    routes: [],
    sites: Array.from({ length: sites }, (_, i) => ({ id: `s${i}`, name: `Site ${String.fromCharCode(65 + (i % 26))}`, lat: 33 + i / 100, lon: -80 - i / 100, heights: { d1: "20", v1: "20" }, batteries: "", batteryAh: "", health: "", antennas: {} })),
    nets: [
      { ...newNet("data", 1), id: "d1", freq: "915", preset: "p1", members: ["s0", "s1", "s2"] },
      { ...newNet("voice", 2), id: "v1", freq: "150", sens: "-116", members: ["s0", "s1"], control: "s0" },
    ],
  };
}

describe("whole-plan sharing", () => {
  it("packs the plan with only the presets its nets use", () => {
    const shared = unpackPlan(packPlan(plan(), [preset("p1"), preset("p2")]))!;
    expect(shared.plan).toEqual(plan());
    expect(shared.presets.map((p) => p.id)).toEqual(["p1"]);
  });

  it("refuses JSON that isn't a plan", () => {
    expect(unpackPlan('{"settings":{}}')).toBeUndefined();
    expect(unpackPlan("not json")).toBeUndefined();
  });

  it("round-trips through a share link", () => {
    const shared = planFromShareHash(planShareHash(plan(), [preset("p1")]))!;
    expect(shared.plan).toEqual(plan());
    expect(planFromShareHash("#plan?plan=!!!")).toBeUndefined();
    expect(planFromShareHash("#mesh?plan=abc")).toBeUndefined();
  });

  it("expands a full plan's QR link back", async () => {
    const p = plan(MAX_SITES);
    const url = `https://example.test/app/${planShareHash(p, [preset("p1")])}`;
    const compact = await compactShareUrl(url);
    expect(compact).toContain("#plan?pz=");
    const hash = await expandShareHash(compact.slice(compact.indexOf("#")));
    expect(planFromShareHash(hash!)!.plan).toEqual(p);
  });

  it("points nets at this device's copies of the presets", () => {
    const p = withPresetIds(plan(), new Map([["p1", "here1"]]));
    expect(p.nets[0].preset).toBe("here1");
    expect(p.nets[1].preset).toBe("");
    expect(isEmptyPlan({ ...p, sites: [], nets: [] })).toBe(true);
  });

  it("carries routes compactly and reads them back", () => {
    const shared = { ...plan(), routes: [{ id: "r1", name: "Gap run", points: [{ lat: 35.123456789, lon: -82.987654321 }, { lat: 35.2, lon: -82.9 }], checkpoints: [] }] };
    const text = packPlan(shared, []);
    expect(text).toContain("[35.12346,-82.98765]");
    expect(unpackPlan(text)!.plan.routes[0].points[0]).toEqual({ lat: 35.12346, lon: -82.98765 });
  });
});
