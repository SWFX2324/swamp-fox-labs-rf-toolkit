import { describe, expect, it } from "vitest";
import { type Plan, newNet } from "./plan";
import { linkToPlan, meshToPlan, netToLink, netToMesh } from "./planTools";

function plan(): Plan {
  const site = (id: string, lat: number, height = "20") => ({ id, name: id === "c" ? "" : id.toUpperCase(), lat, lon: -80, heights: (height ? { d1: height, v1: height } : {}) as Record<string, string>, batteries: "", antennas: {} });
  return {
    name: "P",
    heightUnit: "ft",
    talk: "10",
    health: "80",
    batteryAh: "15",
    sites: [site("a", 33), site("b", 33.05), site("c", 33.1, "")],
    nets: [
      { ...newNet("data", 1), id: "d1", freq: "915", width: "1000", power: "1", gain: "3", sens: "-100", preset: "p1", members: ["a", "b", "c"] },
      { ...newNet("voice", 2), id: "v1", freq: "150.5", power: "5", sens: "-116", members: ["a", "b"], control: "a" },
    ],
  };
}

describe("plan nets in tools", () => {
  it("round-trips a data net through the Mesh Planner unchanged", () => {
    const p = plan();
    const state = netToMesh(p, p.nets[0]);
    expect(state.settings.chanWidth).toBe("1");
    expect(state.nodes.map((n) => n.name)).toEqual(["A", "B", "Site 3"]);
    expect(meshToPlan(p, "d1", state)).toEqual(p);
  });

  it("brings Mesh edits back: moves, new nodes, removed nodes and units", () => {
    const p = plan();
    const state = netToMesh(p, p.nets[0]);
    state.settings = { ...state.settings, freq: "2.4", freqUnit: "GHz", power: "500", powerUnit: "mW", heightUnit: "m" };
    state.nodes[0] = { ...state.nodes[0], lat: 33.2, height: "10" };
    state.nodes.splice(1, 1);
    state.nodes.push({ name: "New", lat: 33.3, lon: -80.1, height: "" });
    const next = meshToPlan(p, "d1", state);
    const net = next.nets[0];
    expect(net.freq).toBe("2400");
    expect(net.power).toBe("0.5");
    expect(next.sites[0]).toMatchObject({ lat: 33.2, heights: { d1: "32.81", v1: "20" } });
    expect(net.members.length).toBe(3);
    expect(net.members).not.toContain("b");
    expect(next.sites.find((s) => s.id === net.members[2])!.name).toBe("New");
    // Site B is still in the plan for other nets.
    expect(next.sites.some((s) => s.id === "b")).toBe(true);
  });

  it("round-trips a voice path through Link Analysis unchanged", () => {
    const p = plan();
    const { settings, pins } = netToLink(p, p.nets[1], "a", "b");
    expect(pins.relay).toBeUndefined();
    const at = (t: string) => ({ lat: Number(t.split(",")[0]), lon: Number(t.split(",")[1]) });
    expect(linkToPlan(p, "v1", "a", "b", settings, { tx: at(pins.tx!), rx: at(pins.rx!) })).toEqual(p);
  });

  it("keeps the weaker radio when the two ends of a Link differ", () => {
    const p = plan();
    const { settings } = netToLink(p, p.nets[1], "a", "b");
    const next = linkToPlan(p, "v1", "a", "b", { ...settings, txPower: "50", rxPower: "2", txSens: "-120", rxSens: "-110" }, {});
    expect(next.nets[1].power).toBe("2");
    expect(next.nets[1].sens).toBe("-110");
  });
});
