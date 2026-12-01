import { describe, expect, it } from "vitest";
import { type Plan, cleanPlan, controlOf, netPairs, netProblems, newNet, planPaths, siteRadios } from "./plan";
import { cositeHits } from "./intermod";

const site = (id: string, lat: number, lon: number) => ({ id, name: id.toUpperCase(), lat, lon, height: "10", batteryAh: "", batteryV: "", antennas: {} });

function samplePlan(): Plan {
  const voice = { ...newNet("voice", 1), id: "v1", freq: "150", members: ["a", "b", "c"], control: "b" };
  const data = { ...newNet("data", 2), id: "d1", freq: "151", width: "12.5", preset: "p1", members: ["a", "b", "c"] };
  return { name: "Test", heightUnit: "ft", talk: "10", usable: "80", sites: [site("a", 33, -80), site("b", 33.1, -80), site("c", 33.2, -80)], nets: [voice, data] };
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
