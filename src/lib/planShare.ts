// The whole plan, to share: as a file, a link, or a QR code. It carries the
// radio presets its nets use, so it works on a device that doesn't have them.
// What arrives is untrusted, so it's rebuilt field by field (cleanPlan,
// cleanPresets) the same way storage is.

import { type Plan, cleanPlan } from "./plan";
import { type RadioPreset, cleanPresets } from "./radioPresets";

/** Marks a plan file, so other JSON isn't mistaken for one. */
const KIND = "rf-toolkit-plan";

export interface SharedPlan {
  plan: Plan;
  presets: RadioPreset[];
}

/** Largest share text accepted, characters: well past a full plan, small enough to refuse junk. */
export const MAX_SHARE_CHARS = 300_000;

/** The plan as JSON for a file or a link, with the presets its nets use. */
export function packPlan(plan: Plan, allPresets: RadioPreset[]): string {
  const used = new Set(plan.nets.map((n) => n.preset).filter(Boolean));
  // Route points go as [lat, lon] pairs to about a meter, which keeps a plan with routes small.
  const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
  const routes = plan.routes.map((r) => ({ ...r, points: r.points.map((p) => [r5(p.lat), r5(p.lon)]) }));
  return JSON.stringify({ kind: KIND, v: 1, plan: { ...plan, routes }, presets: allPresets.filter((p) => used.has(p.id)) });
}

/** A plan from shared JSON, checked; undefined when it isn't one. */
export function unpackPlan(text: string): SharedPlan | undefined {
  if (text.length > MAX_SHARE_CHARS) return undefined;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    if (raw?.kind !== KIND) return undefined;
    return { plan: cleanPlan(raw.plan), presets: cleanPresets(raw.presets) };
  } catch {
    return undefined;
  }
}

/** True when a plan has nothing in it. */
export const isEmptyPlan = (p: Plan) => !p.sites.length && !p.nets.length && !p.routes.length;

/**
 * The plan with its nets pointed at this device's copies of the presets:
 * remap gives the id each shared preset has here.
 */
export function withPresetIds(plan: Plan, remap: Map<string, string>): Plan {
  return { ...plan, nets: plan.nets.map((n) => ({ ...n, preset: n.preset ? (remap.get(n.preset) ?? "") : "" })) };
}

const toB64Url = (bytes: Uint8Array) => {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64Url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** The share hash for a plan: "#plan?plan=…", its JSON as URL-safe base64. */
export function planShareHash(plan: Plan, presets: RadioPreset[]): string {
  return `#plan?plan=${toB64Url(new TextEncoder().encode(packPlan(plan, presets)))}`;
}

/** The plan in a "#plan?plan=…" hash, checked; undefined when there's none or it can't be read. */
export function planFromShareHash(hash: string): SharedPlan | undefined {
  const m = /^#plan\?plan=([A-Za-z0-9_-]+)$/.exec(hash);
  if (!m || m[1].length > MAX_SHARE_CHARS * 2) return undefined;
  try {
    return unpackPlan(new TextDecoder().decode(fromB64Url(m[1])));
  } catch {
    return undefined;
  }
}
