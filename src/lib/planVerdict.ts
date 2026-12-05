// Verdicts for each net in a plan, from the same link math the Mesh Planner
// uses (meshLink, rate ladders, best routes), so a pair of sites gets the same
// numbers here as there.
//
// - Voice: good when every station hears net control with the fade margin
//   kept. Sensitivity takes the voice quality allowance, as in Link Analysis.
// - Data: every pair, then the mesh as a whole: one group over links that keep
//   the fade margin, within the hop limit; with a rate ladder, the slowest
//   pair's best route.
// - Voice & Data: the data check, plus every pair's best route carrying the
//   voice stream after protocol overhead.
//
// Conservative by design: a path without terrain can't be called good. If
// free space alone already fails it, it fails; otherwise it's unchecked, and so
// is the net until its terrain is in.

import type { Environment } from "./environment";
import { type MeshLink, type MeshRadio, connectedGroups, hopCounts, meshLink } from "./mesh";
import { asVoiceQuality, qualityAllowanceDb } from "./modes";
import type { PlanNet, PlanSite } from "./plan";
import { netPairs } from "./plan";
import type { ModelSettings } from "./propagation";
import { type RadioPreset, type Rung, bestRoutes, efficiencyOf, formatRate, hopLimit, ladder, rateAt } from "./radioPresets";
import { distanceBetweenM } from "./geo";
import { wattsToDbm } from "./units";

/** Paths shorter than this don't need terrain, as in the Mesh Planner. */
export const SHORT_PATH_M = 50;

/** What a net's radio works out to, ready for the link math. */
export interface NetRadio {
  freqHz: number;
  txPowerDbm: number;
  gainDbi: number;
  cableLossDb: number;
  /** The signal each link must keep over, dBm: derated, plus the voice allowance or the ladder's slowest step. */
  sensitivityDbm: number;
  fadeMarginDb: number;
  rungs: Rung[];
  hopLimit?: number;
  sharedChannel: boolean;
  /** Share of the air rate left for user data, 0 to 1. */
  efficiency: number;
}

/** The Settings values a net falls back on. */
export interface PlanDefaults {
  gainDbi: number;
  cableLossDb: number;
  fadeMarginDb: number;
  /** Typed sensitivity to the one planned with (Settings derating). */
  derate: (dbm: number) => number;
}

const num = (v: string | undefined) => {
  const x = Number.parseFloat(v ?? "");
  return Number.isFinite(x) ? x : undefined;
};

/** The voice stream a Voice & Data net must carry when none is typed, kbps (as the Mesh Planner's voice net). */
export const DEFAULT_VOICE_KBPS = 16;

/** A net's radio from its fields and preset, or what's missing, in words. */
export function netRadio(net: PlanNet, preset: RadioPreset | undefined, d: PlanDefaults): NetRadio | string {
  const freqMHz = num(net.freq);
  if (!(freqMHz && freqMHz > 0)) return "No frequency.";
  const watts = num(net.power);
  if (!(watts && watts > 0)) return "No transmit power.";
  const data = net.type !== "voice";
  const widthMHz = (num(net.width) ?? 0) / 1000;
  const rungs = data ? ladder(preset, d.derate, widthMHz > 0 ? widthMHz : undefined) : [];
  const typed = num(net.sens);
  let sensitivityDbm: number;
  if (rungs.length) sensitivityDbm = Math.min(...rungs.map((r) => r.sensDbm));
  else if (typed !== undefined) sensitivityDbm = d.derate(typed) + (data ? 0 : qualityAllowanceDb(net.mode, asVoiceQuality(net.voiceQuality)));
  else return "No receiver sensitivity.";
  return {
    freqHz: freqMHz * 1e6,
    txPowerDbm: wattsToDbm(watts),
    gainDbi: num(net.gain) ?? d.gainDbi,
    cableLossDb: d.cableLossDb,
    sensitivityDbm,
    fadeMarginDb: d.fadeMarginDb,
    rungs,
    hopLimit: data ? hopLimit(preset) : undefined,
    sharedChannel: preset?.sharedChannel ?? true,
    efficiency: efficiencyOf(preset),
  };
}

/** Where a path's terrain stands: elevations from the first site to the second, still loading, or failed. */
export type Terrain = number[] | "pending" | "error";

/** What the page knows about each site and path. */
export interface PlanWorld {
  sites: PlanSite[];
  /** A net's antenna height at a site, meters. */
  heightM: (site: PlanSite, netId: string) => number;
  /** Terrain from a to b. */
  terrain: (a: PlanSite, b: PlanSite) => Terrain;
  /** What surrounds a site; undefined while the land-cover map is still loading. */
  environment: (site: PlanSite) => Environment | undefined;
  model: ModelSettings;
  k: number;
}

export type PairState = "good" | "marginal" | "fail" | "unchecked";

export interface PairResult {
  a: string;
  b: string;
  distanceM: number;
  link: MeshLink;
  state: PairState;
  /** Why it's unchecked. */
  waiting?: "terrain" | "terrain-error" | "cover";
  /** Fastest ladder step that keeps the fade margin, kbps. */
  kbps?: number;
}

export type NetStatus = "good" | "marginal" | "fail" | "unchecked" | "incomplete";

export interface NetVerdict {
  status: NetStatus;
  /** One line: the verdict in words. */
  headline: string;
  /** A few short lines of detail. */
  lines: string[];
  pairs: PairResult[];
}

/** One path between two sites, judged conservatively. */
export function judgePair(radio: NetRadio, a: PlanSite, b: PlanSite, w: PlanWorld, netId = ""): PairResult {
  const distanceM = Math.max(1, distanceBetweenM(a, b));
  const short = distanceM < SHORT_PATH_M;
  const t = short ? undefined : w.terrain(a, b);
  const envA = w.environment(a);
  const envB = w.environment(b);
  const mesh: MeshRadio = { ...radio, model: w.model, k: w.k };
  const link = meshLink(mesh, distanceM, w.heightM(a, netId), w.heightM(b, netId), Array.isArray(t) ? t : undefined, 0, envA && envB ? [envA, envB] : undefined);
  const solid = rateAt(link.rslDbm, radio.rungs, radio.fadeMarginDb).solid;
  const base = { a: a.id, b: b.id, distanceM, link, kbps: solid?.kbps };
  // Terrain and clutter only take signal away: a fail without them is a fail with them.
  if (link.status === "fail") return { ...base, state: "fail" };
  if (!short && !Array.isArray(t)) return { ...base, state: "unchecked", waiting: t === "error" ? "terrain-error" : "terrain" };
  if (!envA || !envB) return { ...base, state: "unchecked", waiting: "cover" };
  return { ...base, state: link.status };
}

const list = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const dB = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)} dB`;

/** Why some paths are unchecked, in words. */
function waitingWords(pairs: PairResult[]): string {
  const n = pairs.length;
  const paths = `${n} ${n === 1 ? "path" : "paths"}`;
  if (pairs.some((p) => p.waiting === "terrain-error")) return `Terrain couldn't load for ${paths}, so ${n === 1 ? "it" : "they"} can't be confirmed.`;
  if (pairs.some((p) => p.waiting === "terrain")) return `Loading terrain for ${paths}…`;
  return "Reading the land-cover map…";
}

/** A net's verdict. name gives a site's display name. */
export function judgeNet(net: PlanNet, radio: NetRadio | string, w: PlanWorld, name: (id: string) => string): NetVerdict {
  const at = new Map(w.sites.map((s) => [s.id, s]));
  if (net.channel === "satcom" && net.members.length >= 2) {
    return { status: "unchecked", headline: "Goes through the satellite, so it isn't checked here. Use the SatCom Planning Tool.", lines: [], pairs: [] };
  }
  const pairIds = netPairs(net).filter(([x, y]) => at.has(x) && at.has(y));
  if (typeof radio === "string" || !pairIds.length) {
    return { status: "incomplete", headline: typeof radio === "string" ? radio : net.members.length ? "Only one station." : "No stations.", lines: [], pairs: [] };
  }
  const pairs = pairIds.map(([x, y]) => judgePair(radio, at.get(x)!, at.get(y)!, w, net.id));
  const unchecked = pairs.filter((p) => p.state === "unchecked");
  const weakest = pairs.reduce((m, p) => (p.link.marginDb < m.link.marginDb ? p : m), pairs[0]);
  const weakLine = `Weakest: ${name(weakest.a)} to ${name(weakest.b)}, ${dB(weakest.link.marginDb)} margin${weakest.state === "unchecked" ? " before terrain" : ""}.`;

  if (net.type === "voice") {
    const out = (p: PairResult) => name(p.b);
    const fails = pairs.filter((p) => p.state === "fail");
    if (fails.length) {
      return { status: "fail", headline: `${list(fails.map(out))} can't hear net control.`, lines: [weakLine], pairs };
    }
    if (unchecked.length) return { status: "unchecked", headline: waitingWords(unchecked), lines: [], pairs };
    const marginal = pairs.filter((p) => p.state === "marginal");
    if (marginal.length) {
      return { status: "marginal", headline: `${list(marginal.map(out))} ${marginal.length === 1 ? "hears" : "hear"} net control under the fade margin.`, lines: [weakLine], pairs };
    }
    return { status: "good", headline: `Every station hears net control.`, lines: [weakLine], pairs };
  }

  // Data and Voice & Data: the mesh as a whole. Unchecked paths can't count as links.
  const n = net.members.length;
  const idx = new Map(net.members.map((m, i) => [m, i]));
  const edges = (keep: (p: PairResult) => boolean) => pairs.filter(keep).map((p) => [idx.get(p.a)!, idx.get(p.b)!] as [number, number]);
  const upEdges = edges((p) => p.state === "good" || p.state === "marginal");
  const groups = connectedGroups(n, upEdges);
  const solidGroups = connectedGroups(n, edges((p) => p.state === "good"));
  const memberName = (i: number) => name(net.members[i]);
  const groupWords = (gs: number[][]) => gs.map((g) => (g.length === 1 ? `${memberName(g[0])} on its own` : g.map(memberName).join(", "))).join("; ");

  // Split even counting every unchecked path as a link: it fails whatever terrain shows.
  const hopeful = connectedGroups(n, edges((p) => p.state !== "fail"));
  if (hopeful.length > 1) return { status: "fail", headline: `Splits into ${hopeful.length} groups: ${groupWords(hopeful)}.`, lines: [weakLine], pairs };
  if (unchecked.length) return { status: "unchecked", headline: waitingWords(unchecked), lines: [], pairs };
  if (groups.length > 1) return { status: "fail", headline: `Splits into ${groups.length} groups: ${groupWords(groups)}.`, lines: [weakLine], pairs };

  const lines: string[] = [];
  const hops = hopCounts(n, upEdges);
  const limit = radio.hopLimit;
  const tooFar: string[] = [];
  if (limit) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (hops[i][j] > limit) tooFar.push(`${memberName(i)} and ${memberName(j)}`);
  if (tooFar.length) return { status: "fail", headline: `Past the hop limit of ${limit}: ${list(tooFar.slice(0, 3))}${tooFar.length > 3 ? ` and ${tooFar.length - 3} more` : ""}.`, lines: [weakLine], pairs };

  let status: NetStatus = solidGroups.length === 1 ? "good" : "marginal";
  let headline = status === "good" ? "Every station reaches every other." : "Connected, but only through a marginal link.";
  lines.push(weakLine);

  if (radio.rungs.length) {
    const rated = pairs.flatMap((p) => (p.state === "good" && p.kbps ? [{ a: idx.get(p.a)!, b: idx.get(p.b)!, kbps: p.kbps }] : []));
    const routes = bestRoutes(n, rated, limit ?? n - 1, radio.sharedChannel);
    let slow: { i: number; j: number; kbps: number } | undefined;
    let noRoute = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const r = routes[i][j];
        if (!r) noRoute++;
        else if (!slow || r.kbps < slow.kbps) slow = { i, j, kbps: r.kbps };
      }
    if (slow) lines.push(`Slowest route: ${memberName(slow.i)} to ${memberName(slow.j)}, ${formatRate(slow.kbps)} on the air, about ${formatRate(slow.kbps * radio.efficiency)} of data.`);
    if (noRoute) lines.push(`${noRoute} ${noRoute === 1 ? "pair has" : "pairs have"} no route that keeps the fade margin.`);
    if (net.type === "voicedata") {
      const voice = num(net.voiceRate) ?? DEFAULT_VOICE_KBPS;
      if (noRoute || !slow || slow.kbps * radio.efficiency < voice) {
        status = "fail";
        headline = `Not every route carries the ${formatRate(voice)} voice stream.`;
      } else {
        lines.push(`Every route carries the ${formatRate(voice)} voice stream.`);
      }
    }
  } else {
    lines.push("No rate ladder in the preset, so no throughput.");
    if (net.type === "voicedata") {
      status = "unchecked";
      headline = "Needs a preset with a rate ladder to check the voice stream.";
    }
  }
  return { status, headline, lines, pairs };
}
