import { describe, expect, it } from "vitest";
import { type PlacementContext, meshMetrics, placementBox, placementScore, suggestedGoal, topCells } from "./nodePlacement";

// Four nodes in a line, 0–1 strong, 1–2 marginal, 2–3 strong.
const chain: PlacementContext = {
  n: 4,
  links: [
    { a: 0, b: 1, marginDb: 20 },
    { a: 1, b: 2, marginDb: 2 },
    { a: 2, b: 3, marginDb: 18 },
    { a: 0, b: 3, marginDb: -12 },
  ],
};

describe("meshMetrics", () => {
  it("rates the mesh by its weakest best route", () => {
    const m = meshMetrics(chain);
    expect(m.groups).toBe(1);
    expect(m.worstDb).toBe(2);
  });

  it("finds groups that can't reach each other", () => {
    const split: PlacementContext = { n: 4, links: [{ a: 0, b: 1, marginDb: 10 }, { a: 2, b: 3, marginDb: 10 }, { a: 1, b: 2, marginDb: -3 }] };
    const m = meshMetrics(split);
    expect(m.groups).toBe(2);
    expect(m.groupOf).toEqual([0, 0, 1, 1]);
    expect(m.worstDb).toBe(Number.NEGATIVE_INFINITY);
  });

  it("counts pairs past the hop limit", () => {
    expect(meshMetrics({ ...chain, hopLimit: 2 }).overLimit).toBe(1); // 0 to 3 takes 3 hops
    expect(meshMetrics({ ...chain, hopLimit: 3 }).overLimit).toBe(0);
  });

  it("counts a new node's links", () => {
    // A new node with 15 dB to nodes 1 and 2 gives a stronger route around the marginal link.
    const m = meshMetrics(chain, [Number.NaN, 15, 15, Number.NaN]);
    expect(m.worstDb).toBe(15);
  });
});

describe("placementScore", () => {
  const split: PlacementContext = { n: 4, links: [{ a: 0, b: 1, marginDb: 10 }, { a: 2, b: 3, marginDb: 10 }] };
  const base = meshMetrics(split);

  it("joins groups only where the new node reaches both", () => {
    expect(placementScore("join", split, base, [5, -1, -4, -2])).toBeUndefined();
    const s = placementScore("join", split, base, [5, 8, 3, -2]);
    expect(s?.shadeDb).toBe(3); // best into the first group is 8, into the second 3
  });

  it("ranks a stronger bridge above a weaker one", () => {
    const weak = placementScore("join", split, base, [1, 0, 1, 0])!;
    const strong = placementScore("join", split, base, [9, 0, 7, 0])!;
    expect(strong.key).toBeGreaterThan(weak.key);
  });

  it("firms up the weakest route only when it improves", () => {
    const b = meshMetrics(chain);
    expect(placementScore("firm", chain, b, [30, Number.NaN, Number.NaN, Number.NaN])).toBeUndefined();
    expect(placementScore("firm", chain, b, [Number.NaN, 15, 15, Number.NaN])?.shadeDb).toBe(15);
  });

  it("brings pairs within the hop limit", () => {
    const ctx = { ...chain, hopLimit: 2 };
    const b = meshMetrics(ctx);
    // Linking nodes 0 and 3 directly makes every pair two hops or fewer.
    expect(placementScore("hops", ctx, b, [12, Number.NaN, Number.NaN, 12])).toBeDefined();
    expect(placementScore("hops", ctx, b, [Number.NaN, 12, 12, Number.NaN])).toBeUndefined();
  });

  it("connects a chosen node", () => {
    const ctx: PlacementContext = { n: 3, links: [{ a: 0, b: 1, marginDb: 10 }], target: 2 };
    const b = meshMetrics(ctx);
    expect(b.targetReach).toBe(0);
    const s = placementScore("reach", ctx, b, [Number.NaN, 6, 4]);
    expect(s?.shadeDb).toBe(4);
  });
});

describe("suggestedGoal", () => {
  it("joins first, then the hop limit, then firms up", () => {
    expect(suggestedGoal(meshMetrics({ n: 2, links: [] }))).toBe("join");
    expect(suggestedGoal(meshMetrics({ ...chain, hopLimit: 2 }))).toBe("hops");
    expect(suggestedGoal(meshMetrics(chain))).toBe("firm");
  });
});

describe("placementBox and topCells", () => {
  it("pads the box around the nodes", () => {
    const box = placementBox([{ lat: 35, lon: -80 }, { lat: 35.1, lon: -80.1 }]);
    expect(box.north).toBeGreaterThan(35.1);
    expect(box.west).toBeLessThan(-80.1);
  });

  it("keeps picked cells apart", () => {
    const box = { north: 35.01, south: 35, west: -80.01, east: -80 };
    const keys = new Float32Array([5, 4, 3, 2]);
    const cells = topCells(box, 2, 2, keys, 4, 600);
    expect(cells.length).toBeLessThan(4);
    expect(cells.length).toBeGreaterThan(0);
  });
});
