import { describe, expect, it } from "vitest";
import { findEnvironment } from "./environment";
import { distanceBetweenM } from "./geo";
import { meshLink } from "./mesh";
import { type PlanNet, type PlanSite, cleanPlan, newNet } from "./plan";
import { type NetRadio, type PlanWorld, type Terrain, judgeNet, judgePair, netRadio } from "./planVerdict";
import { defaultModel } from "./propagation";
import type { RadioPreset } from "./radioPresets";

const site = (id: string, lat: number, lon: number): PlanSite => ({ id, name: id.toUpperCase(), lat, lon, heights: {}, batteries: "", batteryAh: "", health: "", antennas: {} });
// Three sites about 5.5 km apart in a line, and one about 3,000 km off.
const A = site("a", 33, -80);
const B = site("b", 33.05, -80);
const C = site("c", 33.1, -80);
const FAR = site("far", 60, -80);
const flat = (n = 40): number[] => new Array(n).fill(10);
const defaults = { gainDbi: 0, cableLossDb: 1, fadeMarginDb: 10, derate: (x: number) => x };

const world = (sites: PlanSite[], terrain: (a: PlanSite, b: PlanSite) => Terrain = () => flat()): PlanWorld => ({
  sites,
  heightM: () => 3,
  terrain,
  environment: () => findEnvironment("none"),
  model: defaultModel,
  k: 4 / 3,
});
const name = (id: string) => id.toUpperCase();
const voiceNet = (members: string[], over: Partial<PlanNet> = {}): PlanNet => ({ ...newNet("voice", 1), freq: "150", sens: "-116", members, ...over });

describe("plan verdicts", () => {
  it("gives a pair the same numbers as the Mesh Planner", () => {
    const radio = netRadio(voiceNet(["a", "b"]), undefined, defaults) as NetRadio;
    const w = world([A, B]);
    const mine = judgePair(radio, A, B, w).link;
    const env = findEnvironment("none");
    const mesh = meshLink({ ...radio, model: defaultModel, k: 4 / 3 }, distanceBetweenM(A, B), 3, 3, flat(), 0, [env, env]);
    expect(mine).toEqual(mesh);
  });

  it("adds the voice quality allowance on voice nets, as Link Analysis does", () => {
    const readable = netRadio(voiceNet(["a"], { voiceQuality: "readable" }), undefined, defaults) as NetRadio;
    const clear = netRadio(voiceNet(["a"], { voiceQuality: "clear" }), undefined, defaults) as NetRadio;
    expect(readable.sensitivityDbm).toBe(-111);
    expect(clear.sensitivityDbm).toBe(-106);
  });

  it("says what a net's radio is missing", () => {
    expect(netRadio(voiceNet(["a"], { freq: "" }), undefined, defaults)).toBe("No frequency.");
    expect(netRadio(voiceNet(["a"], { sens: "" }), undefined, defaults)).toBe("No receiver sensitivity.");
    expect(netRadio(voiceNet(["a"], { power: "0" }), undefined, defaults)).toBe("No transmit power.");
  });

  it("passes a voice net when every station hears net control", () => {
    const v = judgeNet(voiceNet(["a", "b", "c"], { control: "b" }), netRadio(voiceNet([]), undefined, defaults), world([A, B, C]), name);
    expect(v.status).toBe("good");
    expect(v.pairs.map((p) => [p.a, p.b])).toEqual([["b", "a"], ["b", "c"]]);
  });

  it("fails a voice net when a station can't hear net control, naming it", () => {
    const net = voiceNet(["a", "far"], { power: "0.1", control: "a" });
    const v = judgeNet(net, netRadio(net, undefined, defaults), world([A, FAR]), name);
    expect(v.status).toBe("fail");
    expect(v.headline).toBe("FAR can't hear net control.");
  });

  it("won't call a path good without its terrain", () => {
    const net = voiceNet(["a", "b"]);
    const r = netRadio(net, undefined, defaults);
    expect(judgeNet(net, r, world([A, B], () => "pending"), name).status).toBe("unchecked");
    const failed = judgeNet(net, r, world([A, B], () => "error"), name);
    expect(failed.status).toBe("unchecked");
    expect(failed.headline).toMatch(/couldn't load/);
  });

  it("fails without terrain when free space alone already fails", () => {
    const net = voiceNet(["a", "far"], { power: "0.1" });
    expect(judgeNet(net, netRadio(net, undefined, defaults), world([A, FAR], () => "pending"), name).status).toBe("fail");
  });

  const preset: RadioPreset = {
    id: "p1",
    name: "Test",
    rateUnit: "kbps",
    rates: [
      { rate: "1000", sens: "-90" },
      { rate: "100", sens: "-105" },
      { rate: "10", sens: "-115" },
    ],
    sharedChannel: true,
  };
  const dataNet = (type: "data" | "voicedata", members: string[], over: Partial<PlanNet> = {}): PlanNet => ({
    ...newNet(type, 1),
    freq: "400",
    preset: "p1",
    members,
    ...over,
  });

  it("judges a data net as a mesh, with the slowest route", () => {
    const net = dataNet("data", ["a", "b", "c"]);
    const v = judgeNet(net, netRadio(net, preset, defaults), world([A, B, C]), name);
    expect(["good", "marginal"]).toContain(v.status);
    expect(v.lines.some((l) => l.startsWith("Slowest route"))).toBe(true);
  });

  it("fails a data net that splits, even before terrain is in", () => {
    const net = dataNet("data", ["a", "b", "far"]);
    const v = judgeNet(net, netRadio(net, preset, defaults), world([A, B, FAR], () => "pending"), name);
    expect(v.status).toBe("fail");
    expect(v.headline).toMatch(/^Splits into 2 groups/);
  });

  it("fails a Voice & Data net whose routes can't carry the voice stream", () => {
    const ok = dataNet("voicedata", ["a", "b"], { voiceRate: "5" });
    expect(judgeNet(ok, netRadio(ok, preset, defaults), world([A, B]), name).status).not.toBe("fail");
    const tooFast = dataNet("voicedata", ["a", "b"], { voiceRate: "5000" });
    const v = judgeNet(tooFast, netRadio(tooFast, preset, defaults), world([A, B]), name);
    expect(v.status).toBe("fail");
    expect(v.headline).toMatch(/voice stream/);
  });

  it("starts older plans' nets at 5 W", () => {
    const p = cleanPlan({ sites: [A], nets: [{ id: "n1", name: "Old", type: "voice", members: ["a"] }] });
    expect(p.nets[0].power).toBe("5");
    expect(p.nets[0].sens).toBe("");
  });
});
