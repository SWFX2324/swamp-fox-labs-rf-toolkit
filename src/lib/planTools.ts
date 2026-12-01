// Opening a net from the plan in a tool, and bringing the tool's edits back.
// A data net opens in the Mesh Planner, its stations as nodes; a voice net
// opens one station's path to net control in Link Analysis. These turn a net
// into the tool's saved state and back again; planSession swaps that state in
// and out, so the tool's own work is left alone.

import { STATE_VERSION_KEY } from "./appSettings";
import { formatLatLon, type LatLon } from "./geo";
import { MAX_MEMBERS, MAX_SITES, type Plan, type PlanNet, type PlanSite, newSite } from "./plan";
import { asDistanceUnit, asFrequencyUnit, asPowerUnit, fromMeters, toDbm, toHz, toMeters } from "./units";

/** A site's display name: its own, or "Site n" by its place in the list. */
export const siteLabel = (plan: Plan, id: string) => {
  const i = plan.sites.findIndex((s) => s.id === id);
  return i < 0 ? "" : plan.sites[i].name.trim() || `Site ${i + 1}`;
};

/** Saved tab state with every value given, marked current so none is read as an old default. */
const tabState = (values: Record<string, string>) => ({ ...values, [STATE_VERSION_KEY]: "2" });

/** Only the values that are filled in. */
const filled = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== ""));

const num = (v: unknown) => (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
/** A number as short text: up to 4 significant figures, no trailing zeros. */
const short = (v: number) => String(Number(v.toPrecision(4)));

/** A height typed in one unit, as text in another. */
function convertHeight(text: string, from: string, to: string): string {
  const v = num(text);
  if (v === undefined || from === to) return v === undefined ? "" : text;
  return short(fromMeters(toMeters(v, asDistanceUnit(from, "ft")), asDistanceUnit(to, "ft")));
}

/** A frequency field and its unit, in MHz as text; undefined when it isn't a number. */
function mhzText(value: unknown, unit: unknown): string | undefined {
  const v = num(value);
  return v === undefined ? undefined : short(toHz(v, asFrequencyUnit(String(unit ?? "MHz"))) / 1e6);
}

/** A power field and its unit, in watts as text; undefined when it isn't a number. */
function wattsText(value: unknown, unit: unknown): string | undefined {
  const v = num(value);
  return v === undefined ? undefined : short(10 ** (toDbm(v, asPowerUnit(String(unit ?? "W"))) / 10) / 1000);
}

// ---- Mesh Planner ----

/** A Mesh node as saved, with the plan site it came from. */
export interface MeshNodeState {
  name: string;
  lat: number;
  lon: number;
  height: string;
  planSite?: string;
  [k: string]: unknown;
}

/** The Mesh Planner's saved state for a net: its radio as the settings, its stations as nodes. */
export function netToMesh(plan: Plan, net: PlanNet): { settings: Record<string, string>; nodes: MeshNodeState[]; traffic: { gateway: number; flows: [] } } {
  const at = new Map(plan.sites.map((s) => [s.id, s]));
  const width = num(net.width);
  const settings = filled({
    freq: net.freq,
    freqUnit: "MHz",
    power: net.power,
    powerUnit: "W",
    gain: net.gain,
    sens: net.sens,
    preset: net.type === "voice" ? "" : net.preset,
    chanWidth: net.type !== "voice" && width ? short(width / 1000) : "",
    heightUnit: plan.heightUnit,
    trafficPattern: net.type === "voicedata" ? "voice" : "",
    voiceRate: net.voiceRate,
  });
  const nodes = net.members.flatMap((id) => {
    const s = at.get(id);
    return s ? [{ name: siteLabel(plan, id), lat: s.lat, lon: s.lon, height: s.heights[net.id] ?? "", planSite: id }] : [];
  });
  return { settings: tabState(settings), nodes, traffic: { gateway: 0, flows: [] } };
}

/** The plan after the Mesh Planner's edits to a net: its radio, and its stations moved, renamed, added or taken off. */
export function meshToPlan(plan: Plan, netId: string, saved: unknown): Plan {
  const next: Plan = structuredClone(plan);
  const net = next.nets.find((n) => n.id === netId);
  if (!net || typeof saved !== "object" || !saved) return next;
  const { settings = {}, nodes = [] } = saved as { settings?: Record<string, unknown>; nodes?: unknown[] };
  const freq = mhzText(settings.freq, settings.freqUnit);
  if (freq !== undefined) net.freq = freq;
  const watts = wattsText(settings.power, settings.powerUnit);
  if (watts !== undefined) net.power = watts;
  if (num(settings.gain) !== undefined) net.gain = String(settings.gain);
  if (num(settings.sens) !== undefined) net.sens = String(settings.sens);
  if (net.type !== "voice") {
    if (typeof settings.preset === "string") net.preset = settings.preset;
    const w = num(settings.chanWidth);
    if (w && w > 0) net.width = short(w * 1000);
  }
  if (net.type === "voicedata" && num(settings.voiceRate) !== undefined) net.voiceRate = String(settings.voiceRate);
  const unit = typeof settings.heightUnit === "string" ? settings.heightUnit : plan.heightUnit;
  const members: string[] = [];
  for (const raw of Array.isArray(nodes) ? nodes : []) {
    const n = (raw ?? {}) as Record<string, unknown>;
    const lat = Number(n.lat);
    const lon = Number(n.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const name = typeof n.name === "string" ? n.name.slice(0, 40) : "";
    const height = convertHeight(typeof n.height === "string" ? n.height : "", unit, next.heightUnit);
    let site = next.sites.find((s) => s.id === n.planSite);
    if (site) {
      // A name that's only the site's number stays blank, so it renumbers with the list.
      const label = `Site ${next.sites.indexOf(site) + 1}`;
      Object.assign(site, { lat, lon, name: name === label ? site.name : name });
    } else {
      if (next.sites.length >= MAX_SITES) continue;
      site = newSite(lat, lon, name);
      next.sites.push(site);
    }
    if (height) site.heights[netId] = height;
    else delete site.heights[netId];
    if (!members.includes(site.id) && members.length < MAX_MEMBERS) members.push(site.id);
  }
  net.members = members;
  if (!members.includes(net.control)) net.control = "";
  for (const s of Object.keys(net.roles)) if (!members.includes(s)) delete net.roles[s];
  return next;
}

// ---- Link Analysis ----

/** Link Analysis' saved state for one path of a net: settings, and the pins. */
export function netToLink(plan: Plan, net: PlanNet, a: string, b: string): { settings: Record<string, unknown>; pins: Record<string, string | undefined> } {
  const sa = plan.sites.find((s) => s.id === a)!;
  const sb = plan.sites.find((s) => s.id === b)!;
  const settings = filled({
    freq: net.freq,
    freqUnit: "MHz",
    mode: net.mode,
    voiceQuality: net.voiceQuality,
    txName: siteLabel(plan, a),
    rxName: siteLabel(plan, b),
    txPower: net.power,
    rxPower: net.power,
    txPowerUnit: "W",
    rxPowerUnit: "W",
    txSens: net.sens,
    rxSens: net.sens,
    txGain: net.gain,
    rxGain: net.gain,
    txHeight: sa.heights[net.id] ?? "",
    rxHeight: sb.heights[net.id] ?? "",
    txHeightUnit: plan.heightUnit,
    rxHeightUnit: plan.heightUnit,
  });
  return { settings: tabState(settings), pins: { tx: formatLatLon(sa), rx: formatLatLon(sb), relay: undefined } };
}

/**
 * The plan after Link Analysis' edits to one path of a net. The net has one
 * radio, so where the two ends differ it keeps the weaker: the lower power and
 * gain, the higher (worse) sensitivity.
 */
export function linkToPlan(plan: Plan, netId: string, a: string, b: string, settings: unknown, pins: { tx?: LatLon; rx?: LatLon }): Plan {
  const next: Plan = structuredClone(plan);
  const net = next.nets.find((n) => n.id === netId);
  if (!net || typeof settings !== "object" || !settings) return next;
  const s = settings as Record<string, unknown>;
  const freq = mhzText(s.freq, s.freqUnit);
  if (freq !== undefined) net.freq = freq;
  if (typeof s.mode === "string" && s.mode !== "data") net.mode = s.mode as PlanNet["mode"];
  if (s.voiceQuality === "readable" || s.voiceQuality === "clear") net.voiceQuality = s.voiceQuality;
  const weaker = (x: number | undefined, y: number | undefined, pick: (...v: number[]) => number) =>
    x === undefined ? y : y === undefined ? x : pick(x, y);
  const watts = weaker(num(wattsText(s.txPower, s.txPowerUnit)), num(wattsText(s.rxPower, s.rxPowerUnit)), Math.min);
  if (watts !== undefined) net.power = short(watts);
  const sens = weaker(num(s.txSens), num(s.rxSens), Math.max);
  if (sens !== undefined) net.sens = short(sens);
  const gain = weaker(num(s.txGain), num(s.rxGain), Math.min);
  if (gain !== undefined) net.gain = short(gain);
  // Each end's site: where it is, its name and its antenna height.
  const end = (id: string, pin: LatLon | undefined, name: unknown, height: unknown, unit: unknown) => {
    const site: PlanSite | undefined = next.sites.find((x) => x.id === id);
    if (!site) return;
    if (pin) Object.assign(site, { lat: pin.lat, lon: pin.lon });
    if (typeof name === "string" && name !== `Site ${next.sites.indexOf(site) + 1}`) site.name = name.slice(0, 40);
    if (typeof height === "string") {
      const h = convertHeight(height, String(unit ?? next.heightUnit), next.heightUnit);
      if (h) site.heights[netId] = h;
      else delete site.heights[netId];
    }
  };
  end(a, pins.tx, s.txName, s.txHeight, s.txHeightUnit);
  end(b, pins.rx, s.rxName, s.rxHeight, s.rxHeightUnit);
  return next;
}
