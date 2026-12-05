// The unified plan: nets first. A net is a group of stations on one
// frequency (Voice, Data, or Voice & Data); each station is a site, which
// other nets can share. Everything else is worked out from that: the paths
// each net needs (every station to net control for voice; every pair for
// data), and the radios at each site for the co-site check.
//
// One active plan is kept on the device. Like share links, what's read back
// is checked field by field, so a damaged entry can't break the page.

import { setAside } from "./setAside";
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

/** How a net's signal travels: one channel, hopping, or through a narrowband satellite. */
export type NetChannel = "sc" | "hop" | "satcom";

export const NET_CHANNELS: { id: NetChannel; name: string; short: string }[] = [
  { id: "sc", name: "Single Channel", short: "SC" },
  { id: "hop", name: "Frequency Hopping", short: "Freq Hop" },
  { id: "satcom", name: "Narrow Band SATCOM", short: "NB SatCom" },
];

/** A station's job on a net, by its shorthand: net control is the net's control field. */
export type StationRole = "C" | "AC" | "X";

export const STATION_ROLES: { id: StationRole; name: string }[] = [
  { id: "C", name: "Net Control" },
  { id: "AC", name: "Assistant Net Control" },
  { id: "X", name: "Guard" },
];

export interface PlanSite {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Each net's antenna height at this site, by net id, in the plan's height unit, as typed. */
  heights: Record<string, string>;
  /** How many BB-2590 batteries the site has, as typed. */
  batteries: string;
  /** Each BB-2590's rating in 12 V (parallel) mode, amp-hours, as typed; blank for 15. */
  batteryAh: string;
  /** Battery health: share of rated capacity the batteries still hold, percent, as typed; blank for 80. */
  health: string;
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
  /** TX duty cycle: share of the time the radio transmits, percent, as typed; blank for 10. */
  talk: string;
  /** How the signal travels. */
  channel: NetChannel;
  /** NB SatCom: the receive (downlink) frequency, MHz, as typed; freq is transmit. */
  rxFreq: string;
  /** The stations, as site ids, in order. */
  members: string[];
  /** The net control station's site id (C). Voice nets are judged from it. */
  control: string;
  /** Assistant net control (AC, one per net) and guards (X), by site id. */
  roles: Record<string, "AC" | "X">;
}

/** A route for Comms on the Move, kept with the plan so it's saved and shared with it. */
export interface PlanRoute {
  id: string;
  name: string;
  points: LatLon[];
  checkpoints: { name: string; note?: string; lat: number; lon: number }[];
}

export interface Plan {
  name: string;
  heightUnit: "ft" | "m";
  sites: PlanSite[];
  nets: PlanNet[];
  routes: PlanRoute[];
}

export const MAX_NETS = 12;
export const MAX_SITES = 30;
export const MAX_MEMBERS = 10;
export const MAX_ROUTES = 10;
export const MAX_ROUTE_POINTS = 500;
export const MAX_ROUTE_CHECKPOINTS = 30;
/** Where Comms on the Move kept its saved routes before they moved into the plan. */
export const OLD_ROUTES_KEY = "rf-toolkit:cotm-routes";
const MAX_TEXT = 40;

export const PLAN_KEY = "rf-toolkit:plan";

/** A new empty plan. */
export const emptyPlan = (heightUnit: "ft" | "m" = "ft"): Plan => ({ name: "", heightUnit, sites: [], nets: [], routes: [] });

/** A new site at a point, with nothing else set yet. */
export const newSite = (lat: number, lon: number, name = ""): PlanSite => ({ id: newId(), name, lat, lon, heights: {}, batteries: "", batteryAh: "", health: "", antennas: {} });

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
    talk: "",
    channel: "sc",
    rxFreq: "",
    members: [],
    control: "",
    roles: {},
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
  // Plans from before these moved to sites and nets kept one value for the plan.
  const oldTalk = numText(r.talk) === "10" ? "" : numText(r.talk);
  const oldHealth = numText(r.health) === "80" ? "" : numText(r.health);
  const oldAh = numText(r.batteryAh) === "15" ? "" : numText(r.batteryAh);
  // Plans from before per-net heights had one height per site.
  const oldHeight = new Map<string, string>();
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
    const heights: Record<string, string> = {};
    if (typeof o.heights === "object" && o.heights) {
      for (const [net, h] of Object.entries(o.heights as Record<string, unknown>).slice(0, MAX_NETS * 2)) {
        const v = numText(h);
        if (idOf(net) && v) heights[net] = v;
      }
    }
    if (numText(o.height)) oldHeight.set(id, numText(o.height));
    plan.sites.push({ id, name: text(o.name), lat, lon, heights, batteries: numText(o.batteries), batteryAh: numText(o.batteryAh) || oldAh, health: numText(o.health) || oldHealth, antennas });
  }
  for (const n of Array.isArray(r.nets) ? r.nets : []) {
    const o = (n ?? {}) as Record<string, unknown>;
    const id = idOf(o.id);
    if (!id || plan.nets.length >= MAX_NETS) continue;
    const type = (["voice", "data", "voicedata"] as const).find((t) => t === o.type) ?? "voice";
    const members = [...new Set((Array.isArray(o.members) ? o.members : []).map(idOf).filter((m) => seen.has(m)))].slice(0, MAX_MEMBERS);
    const control = idOf(o.control);
    const roles: Record<string, "AC" | "X"> = {};
    if (typeof o.roles === "object" && o.roles) {
      for (const [site, role] of Object.entries(o.roles as Record<string, unknown>)) {
        if (!members.includes(site) || site === control) continue;
        if (role === "X" || (role === "AC" && !Object.values(roles).includes("AC"))) roles[site] = role;
      }
    }
    const channel = (["sc", "hop", "satcom"] as const).find((c) => c === o.channel) ?? (o.mode === "hopping" ? "hop" : "sc");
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
      talk: numText(o.talk) || oldTalk,
      channel,
      rxFreq: numText(o.rxFreq),
      members,
      control: members.includes(control) ? control : "",
      roles,
    });
  }
  plan.routes = cleanRoutes(r.routes);
  for (const site of plan.sites) {
    const h = oldHeight.get(site.id);
    if (!h) continue;
    for (const n of plan.nets) if (n.members.includes(site.id) && !site.heights[n.id]) site.heights[n.id] = h;
  }
  return plan;
}

/** A point as {lat, lon} or [lat, lon], checked; undefined when it isn't one. */
function pointOf(v: unknown): LatLon | undefined {
  const [lat, lon] = Array.isArray(v) ? v.map(Number) : [Number((v as LatLon)?.lat), Number((v as LatLon)?.lon)];
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : undefined;
}

/** Routes rebuilt from untrusted data: named, with at least two points. */
export function cleanRoutes(raw: unknown): PlanRoute[] {
  const out: PlanRoute[] = [];
  const ids = new Set<string>();
  for (const v of Array.isArray(raw) ? raw : []) {
    if (out.length >= MAX_ROUTES) break;
    const o = (v ?? {}) as Record<string, unknown>;
    const points = (Array.isArray(o.points) ? o.points : Array.isArray(o.route) ? o.route : []).map(pointOf).filter((p): p is LatLon => !!p).slice(0, MAX_ROUTE_POINTS);
    const name = text(o.name).trim();
    if (points.length < 2 || !name) continue;
    let id = idOf(o.id);
    if (!id || ids.has(id)) id = newId();
    ids.add(id);
    const checkpoints = (Array.isArray(o.checkpoints) ? o.checkpoints : [])
      .flatMap((c) => {
        const p = pointOf(c);
        if (!p) return [];
        const cc = c as Record<string, unknown>;
        const note = text(cc.note, 120);
        return [{ name: text(cc.name), ...(note ? { note } : {}), ...p }];
      })
      .slice(0, MAX_ROUTE_CHECKPOINTS);
    out.push({ id, name, points, checkpoints });
  }
  return out;
}

/** The plan with every antenna height in another unit. */
export function withHeightUnit(plan: Plan, unit: "ft" | "m"): Plan {
  if (plan.heightUnit === unit) return plan;
  const f = unit === "m" ? 0.3048 : 1 / 0.3048;
  const next: Plan = structuredClone(plan);
  next.heightUnit = unit;
  for (const s of next.sites) {
    for (const [net, h] of Object.entries(s.heights)) s.heights[net] = String(Number((Number(h) * f).toPrecision(4)));
  }
  return next;
}

/** The active plan from storage, or an empty one. */
export function loadPlan(storage: StorageLike): Plan {
  let plan: Plan;
  try {
    plan = cleanPlan(JSON.parse(storage.getItem(PLAN_KEY) ?? "{}"));
  } catch {
    setAside(storage, PLAN_KEY);
    plan = emptyPlan();
  }
  return adoptOldRoutes(storage, plan);
}

/** Moves routes saved by Comms on the Move before routes lived in the plan into it, once. */
function adoptOldRoutes(storage: StorageLike, plan: Plan): Plan {
  let old: PlanRoute[];
  try {
    old = cleanRoutes(JSON.parse(storage.getItem(OLD_ROUTES_KEY) ?? "[]"));
  } catch {
    old = [];
  }
  if (!old.length) return plan;
  const names = new Set(plan.routes.map((r) => r.name.toLowerCase()));
  plan.routes = [...plan.routes, ...old.filter((r) => !names.has(r.name.toLowerCase()))].slice(0, MAX_ROUTES);
  if (savePlan(storage, plan)) {
    try {
      storage.setItem(OLD_ROUTES_KEY, "[]");
    } catch {
      // Tried again next time; names already in the plan aren't added twice.
    }
  }
  return plan;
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

/** The net control station for a voice net: the one marked, or the first member with no role. */
export function controlOf(net: PlanNet): string | undefined {
  // Unmarked, it's the first station without another role.
  return net.members.includes(net.control) ? net.control : (net.members.find((m) => !net.roles[m]) ?? net.members[0]);
}

/** A station's role on a net, or "" for none. */
export function roleOf(net: PlanNet, siteId: string): StationRole | "" {
  if (!net.members.includes(siteId)) return "";
  if (controlOf(net) === siteId && (net.control === siteId || net.type === "voice")) return "C";
  return net.roles[siteId] ?? "";
}

/** Sets a station's role: C moves net control there, AC moves the assistant there, X adds a guard. */
export function setRole(net: PlanNet, siteId: string, role: StationRole | ""): void {
  if (!net.members.includes(siteId)) return;
  delete net.roles[siteId];
  if (net.control === siteId) net.control = "";
  if (role === "C") net.control = siteId;
  else if (role === "AC") {
    for (const [s, r] of Object.entries(net.roles)) if (r === "AC") delete net.roles[s];
    net.roles[siteId] = "AC";
  } else if (role === "X") net.roles[siteId] = "X";
}

/** Takes a site off a net, with its role. */
export function removeMember(net: PlanNet, siteId: string): void {
  net.members = net.members.filter((m) => m !== siteId);
  if (net.control === siteId) net.control = "";
  delete net.roles[siteId];
}

/** True for nets judged as voice (Voice only). Data and Voice & Data nets are judged on data. */
export const isVoiceOnly = (net: PlanNet) => net.type === "voice";

/**
 * The site pairs a net needs to work, as site ids: every station to net
 * control for a Voice net; every pair for Data and Voice & Data nets.
 */
export function netPairs(net: PlanNet): [string, string][] {
  const m = net.members;
  // A satellite net's stations reach each other through the satellite, not over the ground.
  if (m.length < 2 || net.channel === "satcom") return [];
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
    .filter((n) => n.members.includes(siteId) && n.channel !== "hop" && n.mode !== "hopping")
    .map((net) => {
      const f = Number.parseFloat(net.freq);
      const rx = net.channel === "satcom" ? Number.parseFloat(net.rxFreq) : f;
      return { net, radio: { name: net.name, txMHz: f, rxMHz: rx > 0 ? rx : f, widthKHz: Number.parseFloat(net.width) } };
    });
}

/** What's missing from a net before it can be checked, in words; empty when nothing is. */
export function netProblems(net: PlanNet): string[] {
  const out: string[] = [];
  if (!(Number.parseFloat(net.freq) > 0)) out.push("No frequency.");
  if (!(Number.parseFloat(net.width) > 0)) out.push("No channel width.");
  if (!(Number.parseFloat(net.power) > 0)) out.push("No transmit power.");
  if (net.members.length < 2) out.push(net.members.length ? "Only one station." : "No stations.");
  if (net.type !== "voice" && !net.preset && net.channel !== "satcom") out.push("No radio preset for the data rate.");
  return out;
}
