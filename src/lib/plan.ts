// The unified plan: nets first. A net is a group of stations on one
// frequency (Voice, Data, or Voice & Data); each station is a site, which
// other nets can share. Everything else is worked out from that: the paths
// each net needs (every station to net control for voice; every pair for
// data), and the radios at each site for the co-site check.
//
// One active plan is kept on the device. Like share links, what's read back
// is checked field by field, so a damaged entry can't break the page.

import { findDesign } from "./antenna";
import type { LatLon } from "./geo";
import type { SiteRadio } from "./intermod";
import { type ModeId, MODES } from "./modes";
import type { StorageLike } from "./pathStore";

export type NetType = "voice" | "data" | "voicedata";

export const NET_TYPES: { id: NetType; name: string }[] = [
  { id: "voice", name: "Voice" },
  { id: "data", name: "Data" },
  { id: "voicedata", name: "Voice & Data" },
];

export interface PlanSite {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Antenna height in the plan's height unit, as typed. */
  height: string;
  /** The site's battery: amp-hours and volts, as typed; blank for none. */
  batteryAh: string;
  batteryV: string;
  /** The antenna this site builds for each net, by net id: an Antenna Length design id. */
  antennas: Record<string, string>;
}

export interface PlanNet {
  id: string;
  name: string;
  type: NetType;
  /** MHz, as typed. */
  freq: string;
  /** Channel width, kHz, as typed. */
  width: string;
  /** Voice and Voice & Data nets: the voice mode. */
  mode: ModeId;
  /** Voice and Voice & Data nets: Readable or Clear. */
  voiceQuality: string;
  /** Data and Voice & Data nets: a Mesh radio preset by id; blank for none. */
  preset: string;
  /** Transmit power, W, as typed. */
  power: string;
  /** Antenna gain, dBi, as typed; blank for the Settings value. */
  gain: string;
  /** Receiver sensitivity, dBm, as typed. A preset's rate ladder wins over it on data nets. */
  sens: string;
  /** Voice & Data nets: the voice stream each route must carry, kbps, as typed; blank for 16. */
  voiceRate: string;
  /** The radio's draw from its battery while transmitting and while listening, W, as typed; blank for an estimate. */
  txDraw: string;
  rxDraw: string;
  /** The stations, as site ids, in order. */
  members: string[];
  /** Voice nets: the net control station's site id. */
  control: string;
}

export interface Plan {
  name: string;
  heightUnit: "ft" | "m";
  /** Share of the time each radio transmits, percent, as typed: for battery runtime. */
  talk: string;
  /** Share of each battery's rating that can be used, percent, as typed. */
  usable: string;
  sites: PlanSite[];
  nets: PlanNet[];
}

export const MAX_NETS = 12;
export const MAX_SITES = 30;
export const MAX_MEMBERS = 10;
const MAX_TEXT = 40;

export const PLAN_KEY = "rf-toolkit:plan";

/** A new empty plan. */
export const emptyPlan = (heightUnit: "ft" | "m" = "ft"): Plan => ({ name: "", heightUnit, talk: "10", usable: "80", sites: [], nets: [] });

/** A new site at a point, with nothing else set yet. */
export const newSite = (lat: number, lon: number, name = ""): PlanSite => ({ id: newId(), name, lat, lon, height: "", batteryAh: "", batteryV: "", antennas: {} });

/** A short random id. */
export const newId = () => Math.random().toString(36).slice(2, 10);

/** The usual channel width for a mode, kHz. */
export function modeWidthKHz(mode: string): number {
  return { "fm-narrow": 12.5, "fm-wide": 25, am: 10, ssb: 3, digital: 12.5 }[mode] ?? 12.5;
}

/** A new net of a type, named for its place in the list. */
export function newNet(type: NetType, n: number): PlanNet {
  return {
    id: newId(),
    name: `Net ${n}`,
    type,
    freq: "",
    width: type === "data" ? "1000" : "12.5",
    mode: type === "data" ? "data" : type === "voicedata" ? "digital" : "fm-narrow",
    voiceQuality: "readable",
    preset: "",
    power: "5",
    gain: "",
    sens: "",
    voiceRate: "",
    txDraw: "",
    rxDraw: "",
    members: [],
    control: "",
  };
}

const text = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.slice(0, max) : "");
const idOf = (v: unknown) => (typeof v === "string" && /^[a-z0-9]{1,16}$/.test(v) ? v : "");
const MODE_IDS = new Set<string>(MODES.map((m) => m.id));
/** A number field as typed, or blank when it isn't a number. */
const numText = (v: unknown, fallback = "") => {
  const s = typeof v === "string" ? v.slice(0, 12) : "";
  return s !== "" && Number.isFinite(Number(s)) ? s : fallback;
};

/** A plan rebuilt from untrusted data, keeping only what's valid; nets keep only members that are real sites. */
export function cleanPlan(raw: unknown): Plan {
  const r = (typeof raw === "object" && raw ? raw : {}) as Record<string, unknown>;
  const plan = emptyPlan(r.heightUnit === "m" ? "m" : "ft");
  plan.name = text(r.name);
  plan.talk = numText(r.talk, "10");
  plan.usable = numText(r.usable, "80");
  const seen = new Set<string>();
  for (const s of Array.isArray(r.sites) ? r.sites : []) {
    const o = (s ?? {}) as Record<string, unknown>;
    const id = idOf(o.id);
    const lat = Number(o.lat);
    const lon = Number(o.lon);
    if (!id || seen.has(id) || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    if (plan.sites.length >= MAX_SITES) break;
    seen.add(id);
    const antennas: Record<string, string> = {};
    if (typeof o.antennas === "object" && o.antennas) {
      for (const [net, design] of Object.entries(o.antennas as Record<string, unknown>).slice(0, MAX_NETS * 2)) {
        if (idOf(net) && typeof design === "string" && findDesign(design)) antennas[net] = design;
      }
    }
    plan.sites.push({ id, name: text(o.name), lat, lon, height: text(o.height, 12), batteryAh: numText(o.batteryAh), batteryV: numText(o.batteryV), antennas });
  }
  for (const n of Array.isArray(r.nets) ? r.nets : []) {
    const o = (n ?? {}) as Record<string, unknown>;
    const id = idOf(o.id);
    if (!id || plan.nets.length >= MAX_NETS) continue;
    const type = (["voice", "data", "voicedata"] as const).find((t) => t === o.type) ?? "voice";
    const members = [...new Set((Array.isArray(o.members) ? o.members : []).map(idOf).filter((m) => seen.has(m)))].slice(0, MAX_MEMBERS);
    const control = idOf(o.control);
    plan.nets.push({
      id,
      name: text(o.name),
      type,
      freq: text(o.freq, 16),
      width: text(o.width, 12),
      mode: (MODE_IDS.has(String(o.mode)) ? o.mode : "fm-narrow") as ModeId,
      voiceQuality: o.voiceQuality === "clear" || o.voiceQuality === "threshold" ? (o.voiceQuality as string) : "readable",
      preset: typeof o.preset === "string" && /^[a-z0-9-]{0,40}$/.test(o.preset) ? o.preset : "",
      // Plans from before these fields start at 5 W and blanks.
      power: o.power === undefined ? "5" : numText(o.power),
      gain: numText(o.gain),
      sens: numText(o.sens),
      voiceRate: numText(o.voiceRate),
      txDraw: numText(o.txDraw),
      rxDraw: numText(o.rxDraw),
      members,
      control: members.includes(control) ? control : "",
    });
  }
  return plan;
}

/** The active plan from storage, or an empty one. */
export function loadPlan(storage: StorageLike): Plan {
  try {
    return cleanPlan(JSON.parse(storage.getItem(PLAN_KEY) ?? "{}"));
  } catch {
    return emptyPlan();
  }
}

/** Saves the active plan; false when storage refuses. */
export function savePlan(storage: StorageLike, plan: Plan): boolean {
  try {
    storage.setItem(PLAN_KEY, JSON.stringify(plan));
    return true;
  } catch {
    return false;
  }
}

/** The net control station for a voice net: the one marked, or the first member. */
export function controlOf(net: PlanNet): string | undefined {
  return net.members.includes(net.control) ? net.control : net.members[0];
}

/** True for nets judged as voice (Voice only). Data and Voice & Data nets are judged on data. */
export const isVoiceOnly = (net: PlanNet) => net.type === "voice";

/**
 * The site pairs a net needs to work, as site ids: every station to net
 * control for a Voice net; every pair for Data and Voice & Data nets.
 */
export function netPairs(net: PlanNet): [string, string][] {
  const m = net.members;
  if (m.length < 2) return [];
  if (isVoiceOnly(net)) {
    const c = controlOf(net)!;
    return m.filter((s) => s !== c).map((s) => [c, s]);
  }
  const out: [string, string][] = [];
  for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) out.push([m[i], m[j]]);
  return out;
}

/** Every path the plan needs, once each, as points: for the offline check. */
export function planPaths(plan: Plan): { a: LatLon; b: LatLon }[] {
  const at = new Map(plan.sites.map((s) => [s.id, s]));
  const seen = new Set<string>();
  const out: { a: LatLon; b: LatLon }[] = [];
  for (const net of plan.nets) {
    for (const [x, y] of netPairs(net)) {
      const key = [x, y].sort().join("|");
      const a = at.get(x);
      const b = at.get(y);
      if (seen.has(key) || !a || !b) continue;
      seen.add(key);
      out.push({ a, b });
    }
  }
  return out;
}

/** The radios at a site, one per net it's in, for the co-site check. Frequency-hopping nets are left out: they have no one frequency. */
export function siteRadios(plan: Plan, siteId: string): { net: PlanNet; radio: SiteRadio }[] {
  return plan.nets
    .filter((n) => n.members.includes(siteId) && n.mode !== "hopping")
    .map((net) => {
      const f = Number.parseFloat(net.freq);
      return { net, radio: { name: net.name, txMHz: f, rxMHz: f, widthKHz: Number.parseFloat(net.width) } };
    });
}

/** What's missing from a net before it can be checked, in words; empty when nothing is. */
export function netProblems(net: PlanNet): string[] {
  const out: string[] = [];
  if (!(Number.parseFloat(net.freq) > 0)) out.push("No frequency.");
  if (!(Number.parseFloat(net.width) > 0)) out.push("No channel width.");
  if (!(Number.parseFloat(net.power) > 0)) out.push("No transmit power.");
  if (net.members.length < 2) out.push(net.members.length ? "Only one station." : "No stations.");
  if (net.type !== "voice" && !net.preset) out.push("No radio preset for the data rate.");
  return out;
}
