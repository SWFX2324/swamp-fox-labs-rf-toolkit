import { describe, expect, it } from "vitest";
import { type Edge, type RatedEdge, flowLoad, routeLatencyMs, routePaths, voiceNetLoad, weakPoints } from "./meshNetwork";
import { bestRoutes } from "./radioPresets";

// A chain 0–1–2–3 with a spur 1–4: node 1 holds everything together.
const chain: Edge[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [1, 4],
];

describe("weakPoints", () => {
  it("finds the nodes whose loss splits the mesh", () => {
    const w = weakPoints(5, chain);
    const one = w.cutters.find((c) => c.node === 1)!;
    expect(one.cutOff).toEqual([0, 4]); // 2 and 3 stay together as the largest group
    expect(w.cutters.find((c) => c.node === 2)?.cutOff).toEqual([3]);
    expect(w.cutters.some((c) => c.node === 0)).toBe(false);
  });

  it("counts the routes through each node", () => {
    const w = weakPoints(5, chain);
    expect(w.routed).toBe(10);
    expect(w.through[1]).toBe(5); // 0–2, 0–3, 0–4, 2–4, 3–4
    expect(w.through[0]).toBe(0);
  });

  it("has no weak points in a ring", () => {
    expect(weakPoints(3, [[0, 1], [1, 2], [2, 0]]).cutters).toEqual([]);
  });
});

describe("routePaths", () => {
  const links: RatedEdge[] = [
    { a: 0, b: 1, kbps: 1000 },
    { a: 1, b: 2, kbps: 1000 },
    { a: 0, b: 2, kbps: 200 },
  ];

  it("picks the route with the least airtime on a shared channel", () => {
    // Direct at 200 kbps costs 1/200; two hops at 1000 cost 2/1000, less.
    expect(routePaths(3, links, 3)[0][2]).toEqual([0, 1, 2]);
  });

  it("keeps to the hop limit", () => {
    expect(routePaths(3, links, 1)[0][2]).toEqual([0, 2]);
  });

  it("agrees with bestRoutes on hop counts", () => {
    const paths = routePaths(3, links, 3);
    const routes = bestRoutes(3, links, 3);
    expect(paths[0][2]!.length - 1).toBe(routes[0][2]!.hops);
  });
});

describe("flowLoad and voiceNetLoad", () => {
  const rate = () => 1000;
  // 0 hears 1, 1 hears 0 and 2, 2 hears 1.
  const hears = (i: number, j: number) => Math.abs(i - j) === 1;
  const paths = routePaths(3, [{ a: 0, b: 1, kbps: 1000 }, { a: 1, b: 2, kbps: 1000 }], 3);

  it("counts each hop's airtime at every node that hears it", () => {
    // 100 kbps over two 1000 kbps hops at 50% efficiency: each hop takes 20% of the air.
    const { load } = flowLoad(3, [{ from: 0, to: 2, kbps: 100 }], paths, rate, hears, 0.5);
    expect(load[0]).toBeCloseTo(0.4); // its own send, and node 1's that it hears
    expect(load[1]).toBeCloseTo(0.4); // its own send, and node 0's
    expect(load[2]).toBeCloseTo(0.2); // only node 1's send
  });

  it("reports flows with no route", () => {
    const r = flowLoad(3, [{ from: 0, to: 2, kbps: 10 }], [[], [], []], rate, hears, 1);
    expect(r.unrouted.length).toBe(1);
  });

  it("loads every node in a voice net", () => {
    // 16 kbps flooded at 1000 kbps, 50% efficiency: 3.2% per send heard.
    const load = voiceNetLoad(3, [0, 1, 2], 16, 1000, hears, 0.5);
    expect(load[1]).toBeCloseTo(0.096);
    expect(load[0]).toBeCloseTo(0.064);
  });
});

describe("routeLatencyMs", () => {
  it("adds each hop's delay and airtime", () => {
    // Two hops, 5 ms each, plus 12,000 bits at 1000 kbps × 0.5 = 24 ms each.
    expect(routeLatencyMs([0, 1, 2], () => 1000, 5, 0.5)).toBeCloseTo(58);
  });
});
