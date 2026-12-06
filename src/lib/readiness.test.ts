import { describe, expect, it } from "vitest";
import { coarsePathTerrainTiles, coverageTerrainTiles, pathTerrainTiles, readCoveragePlan, readLinkPlan, readMeshPlan } from "./readiness";
import { chooseZoom, tilesCovering } from "./terrainTiles";

/** A storage holding the given keys. */
const store = (items: Record<string, unknown>) => ({
  getItem: (k: string) => (k in items ? JSON.stringify(items[k]) : null),
  setItem: () => {},
});

describe("reading plans", () => {
  it("reads Link's pins, with the relay splitting the path in two", () => {
    expect(readLinkPlan(store({}))).toBeUndefined();
    const plain = readLinkPlan(store({ "rf-toolkit:terrain": { tx: "33.0, -80.0", rx: "33.1, -80.1" } }))!;
    expect(plain.paths.length).toBe(1);
    expect(plain.auto).toBe(false);
    const relayed = readLinkPlan(
      store({ "rf-toolkit:terrain": { tx: "33.0, -80.0", rx: "33.1, -80.1", relay: "33.05, -80.05" }, "rf-toolkit:link-budget": { environment: "auto" } }),
    )!;
    expect(relayed.paths.length).toBe(2);
    expect(relayed.auto).toBe(true);
  });

  it("reads Mesh's nodes and skips pairs under 50 m apart", () => {
    const plan = readMeshPlan(
      store({ "rf-toolkit:mesh": { nodes: [{ lat: 33, lon: -80 }, { lat: 33.0001, lon: -80 }, { lat: 33.05, lon: -80 }] } }),
    )!;
    expect(plan.points.length).toBe(3);
    expect(plan.paths.length).toBe(2);
    expect(readMeshPlan(store({ "rf-toolkit:mesh": { nodes: [{ lat: 33, lon: -80 }] } }))).toBeUndefined();
  });

  it("reads Coverage's sites and radius, taking an unset radius as 6 miles", () => {
    const plan = readCoveragePlan(store({ "rf-toolkit:coverage": { site: "33.0, -80.0" }, "rf-toolkit:coverage-sites": [{ lat: 33.1, lon: -80 }] }))!;
    expect(plan.area!.sites.length).toBe(2);
    expect(plan.area!.radiusM).toBeCloseTo(9656, 0);
    const km = readCoveragePlan(store({ "rf-toolkit:coverage": { site: "33.0, -80.0", radius: "10", radiusUnit: "km" } }))!;
    expect(km.area!.radiusM).toBe(10_000);
  });
});

describe("tiles to look for", () => {
  it("matches what Coverage loads", () => {
    const site = { lat: 33, lon: -80 };
    const z = chooseZoom(site, 10_000, 36);
    expect(coverageTerrainTiles([site], 10_000)).toEqual(tilesCovering(site, 10_000, z));
  });

  it("needs a few tiles for a short path, all at one zoom", () => {
    const tiles = pathTerrainTiles({ lat: 33, lon: -80 }, { lat: 33.05, lon: -80.05 });
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThanOrEqual(40);
    expect(new Set(tiles.map((t) => t.z)).size).toBe(1);
  });

  it("uses 10 m tiles for a short path, with a 30 m fallback", () => {
    const a = { lat: 35.6, lon: -82.55 };
    const b = { lat: 35.62, lon: -82.5 };
    expect(pathTerrainTiles(a, b)[0]!.z).toBe(14);
    expect(coarsePathTerrainTiles(a, b)[0]!.z).toBe(12);
  });
});
