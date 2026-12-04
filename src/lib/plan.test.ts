import { describe, expect, it } from "vitest";
import { type Plan, OLD_ROUTES_KEY, PLAN_KEY, cleanPlan, cleanRoutes, controlOf, loadPlan, netPairs, netProblems, newNet, planPaths, siteRadios } from "./plan";
import { cositeHits } from "./intermod";

const site = (id: string, lat: number, lon: number) => ({ id, name: id.toUpperCase(), lat, lon, heights: {}, batteries: "", batteryAh: "", health: "", antennas: {} });

function samplePlan(): Plan {
  const voice = { ...newNet("voice", 1), id: "v1", freq: "150", members: ["a", "b", "c"], control: "b" };
  const data = { ...newNet("data", 2), id: "d1", freq: "151", width: "12.5", preset: "p1", members: ["a", "b", "c"] };
  return { name: "Test", heightUnit: "ft", sites: [site("a", 33, -80), site("b", 33.1, -80), site("c", 33.2, -80)], nets: [voice, data], routes: [] };
}

describe("plan", () => {
  it("checks every station against net control on a voice net", () => {
    const p = samplePlan();
    expect(controlOf(p.nets[0])).toBe("b");
    expect(netPairs(p.nets[0])).toEqual([["b", "a"], ["b", "c"]]);
  });

  it("checks every pair on a data net", () => {
    expect(netPairs(samplePlan().nets[1]).length).toBe(3);
  });

  it("lists each needed path once across nets", () => {
    expect(planPaths(samplePlan()).length).toBe(3);
  });

  it("puts one radio per net at a site, for the co-site check", () => {
    const p = samplePlan();
    const radios = siteRadios(p, "a").map((r) => r.radio);
    expect(radios.map((r) => r.txMHz)).toEqual([150, 151]);
    // 150 and 151 at one site: each transmitter is 1 MHz from the other's receiver.
    expect(cositeHits(radios).some((h) => h.kind === "spacing")).toBe(true);
  });

  it("names what a net is missing", () => {
    expect(netProblems(newNet("data", 1))).toEqual(["No frequency.", "No stations.", "No radio preset for the data rate."]);
    expect(netProblems(samplePlan().nets[0])).toEqual([]);
  });

  it("drops bad data when reading a plan back", () => {
    const raw = JSON.parse(JSON.stringify(samplePlan()));
    raw.sites.push({ id: "bad", lat: 200, lon: 0 });
    raw.nets[0].members.push("ghost");
    raw.nets[0].control = "ghost2";
    raw.nets[1].type = "evil";
    const p = cleanPlan(raw);
    expect(p.sites.length).toBe(3);
    expect(p.nets[0].members).toEqual(["a", "b", "c"]);
    expect(p.nets[0].control).toBe("");
    expect(p.nets[1].type).toBe("voice");
    expect(cleanPlan("nonsense").nets).toEqual([]);
  });
});

describe("roles, modes and per-net heights", () => {
  it("gives a station one role: C moves net control, AC moves the assistant, X adds guards", async () => {
    const { setRole, roleOf } = await import("./plan");
    const net = { ...newNet("voice", 1), members: ["a", "b", "c"] };
    expect(roleOf(net, "a")).toBe("C");
    setRole(net, "b", "C");
    expect([roleOf(net, "a"), roleOf(net, "b")]).toEqual(["", "C"]);
    setRole(net, "a", "AC");
    setRole(net, "c", "AC");
    expect([roleOf(net, "a"), roleOf(net, "c")]).toEqual(["", "AC"]);
    setRole(net, "a", "X");
    setRole(net, "b", "X");
    setRole(net, "c", "");
    // With no C marked, the first station without a role is net control.
    expect([roleOf(net, "a"), roleOf(net, "b"), roleOf(net, "c")]).toEqual(["X", "X", "C"]);
    const data = { ...newNet("data", 2), members: ["a", "b"] };
    expect(roleOf(data, "a")).toBe("");
  });

  it("moves an old plan's one site height onto each of its nets, and reads modes back", () => {
    const raw = JSON.parse(JSON.stringify(samplePlan()));
    raw.sites[0].height = "25";
    delete raw.sites[0].heights;
    raw.nets[0].mode = "hopping";
    delete raw.nets[0].channel;
    raw.nets[1].channel = "satcom";
    raw.nets[0].roles = { b: "AC", c: "AC", z: "X" };
    const p = cleanPlan(raw);
    expect(p.sites[0].heights).toEqual({ [p.nets[0].id]: "25", [p.nets[1].id]: "25" });
    expect(p.nets.map((n) => n.channel)).toEqual(["hop", "satcom"]);
    // B is net control, so it keeps C; one AC only, and only real stations.
    expect(p.nets[0].roles).toEqual({ c: "AC" });
  });

  it("leaves satellite nets out of the ground paths, and uses their receive frequency for co-site", async () => {
    const { netPairs, siteRadios } = await import("./plan");
    const p = samplePlan();
    p.nets[1] = { ...p.nets[1], channel: "satcom", freq: "300", rxFreq: "250" };
    expect(netPairs(p.nets[1])).toEqual([]);
    const r = siteRadios(p, "a").find((x) => x.net.id === p.nets[1].id)!;
    expect([r.radio.txMHz, r.radio.rxMHz]).toEqual([300, 250]);
  });
});

describe("plan-wide values moved to sites and nets", () => {
  it("moves an old plan's duty cycle to its nets and battery values to its sites", () => {
    const raw = JSON.parse(JSON.stringify(samplePlan()));
    Object.assign(raw, { talk: "25", health: "70", batteryAh: "16.4" });
    for (const n of raw.nets) delete n.talk;
    for (const s of raw.sites) {
      delete s.health;
      delete s.batteryAh;
    }
    const p = cleanPlan(raw);
    expect(p.nets.map((n) => n.talk)).toEqual(["25", "25"]);
    expect(p.sites[0]).toMatchObject({ health: "70", batteryAh: "16.4" });
  });

  it("converts every height when the unit changes", async () => {
    const { withHeightUnit } = await import("./plan");
    const p = samplePlan();
    p.sites[0].heights = { v1: "100" };
    const m = withHeightUnit(p, "m");
    expect(m.heightUnit).toBe("m");
    expect(m.sites[0].heights.v1).toBe("30.48");
    expect(withHeightUnit(m, "ft").sites[0].heights.v1).toBe("100");
  });

  it("keeps routes with the plan, checked point by point", () => {
    const routes = cleanRoutes([
      { name: "Gap run", points: [[35.6, -82.5], { lat: 35.5, lon: -82.4 }, [999, 0]], checkpoints: [{ name: "CP", note: "Fuel", lat: 35.55, lon: -82.45 }] },
      { name: "", points: [[1, 1], [2, 2]] },
      { name: "One point", points: [[1, 1]] },
    ]);
    expect(routes.length).toBe(1);
    expect(routes[0].points).toEqual([{ lat: 35.6, lon: -82.5 }, { lat: 35.5, lon: -82.4 }]);
    expect(routes[0].checkpoints[0]).toEqual({ name: "CP", note: "Fuel", lat: 35.55, lon: -82.45 });
    expect(cleanPlan({ routes: [{ name: "R", points: [[1, 1], [2, 2]] }] }).routes.length).toBe(1);
  });

  it("moves routes saved before they lived in the plan into it, once", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    store.set(PLAN_KEY, JSON.stringify({ name: "P", routes: [{ id: "r1", name: "Gap run", points: [[1, 1], [2, 2]] }] }));
    store.set(OLD_ROUTES_KEY, JSON.stringify([{ name: "gap run", route: [{ lat: 3, lon: 3 }, { lat: 4, lon: 4 }] }, { name: "North", route: [{ lat: 5, lon: 5 }, { lat: 6, lon: 6 }] }]));
    expect(loadPlan(storage).routes.map((r) => r.name)).toEqual(["Gap run", "North"]);
    expect(store.get(OLD_ROUTES_KEY)).toBe("[]");
    expect(loadPlan(storage).routes.length).toBe(2);
  });
});
