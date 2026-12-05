// Named plans kept on the device, and share links that carry a plan in the
// URL fragment. A fragment never reaches the web server. Shared links are
// untrusted input, so everything read from one is validated: only known
// settings as short strings, and finite coordinates.

import { setAside } from "./setAside";
import type { StorageLike } from "./pathStore";
import { isFilePatternId } from "./antennaFile";
import { type RadioPreset, cleanPreset, cleanPresets } from "./radioPresets";

export interface Plan {
  settings: Record<string, string>;
  /** Mesh nodes, when the plan has any. */
  nodes?: PlanNode[];
  /** The radio preset the plan uses, so it works on a device that doesn't have it. */
  preset?: RadioPreset;
  /** Other presets the plan uses (a mesh node's, a coverage receiver's), for the same reason. */
  nodePresets?: RadioPreset[];
}

export interface PlanNode {
  name: string;
  lat: number;
  lon: number;
  height: string;
  /** Antenna pattern id, when not omni. */
  antenna?: string;
  /** Degrees true the antenna points, as typed. */
  aim?: string;
  /** The node's own radio, as typed; blank or missing uses the shared one. */
  power?: string;
  powerUnit?: string;
  gain?: string;
  cable?: string;
  sens?: string;
  /** Which radio the node uses: blank for the net's, "custom", or a preset id. */
  preset?: string;
}

const NODE_RADIO_KEYS = ["power", "gain", "cable", "sens"] as const;

const MAX_ENCODED = 8000;
const MAX_VALUE = 80;
const MAX_NODES = 10;

/**
 * Packs a plan into text for a share link: JSON, then base64 with the URL-safe
 * characters (- and _ instead of + and /) and no padding, so it fits in a link
 * without escaping. Done byte by byte so names in any language survive.
 */
export function encodePlan(plan: Plan): string {
  const bytes = new TextEncoder().encode(JSON.stringify(plan));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Decode and validate; undefined for anything malformed or oversized. */
export function decodePlan(encoded: string, settingNames: string[]): Plan | undefined {
  if (!encoded || encoded.length > MAX_ENCODED || !/^[A-Za-z0-9_-]+$/.test(encoded)) return undefined;
  try {
    const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return sanitizePlan(JSON.parse(new TextDecoder().decode(bytes)), settingNames);
  } catch {
    return undefined;
  }
}

/**
 * Rebuilds a plan from untrusted data (a share link or storage), keeping only
 * what is valid: the tool's own setting names with short text values, up to
 * MAX_NODES nodes with real coordinates, and presets that pass their own checks.
 * Anything else is dropped rather than trusted.
 */
export function sanitizePlan(raw: unknown, settingNames: string[]): Plan | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { settings, nodes, preset, nodePresets } = raw as { settings?: unknown; nodes?: unknown; preset?: unknown; nodePresets?: unknown };
  const clean: Plan = { settings: {} };
  const p = cleanPreset(preset);
  if (p) clean.preset = p;
  const np = cleanPresets(nodePresets).slice(0, 10);
  if (np.length) clean.nodePresets = np;
  if (typeof settings === "object" && settings !== null) {
    for (const name of settingNames) {
      const value = (settings as Record<string, unknown>)[name];
      if (typeof value === "string" && value.length <= MAX_VALUE) clean.settings[name] = value;
    }
  }
  if (Array.isArray(nodes)) {
    clean.nodes = nodes.slice(0, MAX_NODES).flatMap((n): PlanNode[] => {
      const raw = (n ?? {}) as Record<string, unknown>;
      const { name, lat, lon, height, antenna, aim, powerUnit, preset: nodePreset } = raw;
      if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
      return [{
        name: typeof name === "string" ? name.slice(0, MAX_VALUE) : "",
        lat,
        lon,
        height: typeof height === "string" ? height.slice(0, 12) : "",
        // A built-in shape ("sector90") or an imported pattern ("file-sector90-k3j9x2ab").
        ...(typeof antenna === "string" && (/^[a-z0-9]{1,16}$/.test(antenna) || isFilePatternId(antenna)) ? { antenna } : {}),
        ...(typeof aim === "string" && aim.length <= 12 ? { aim } : {}),
        ...Object.fromEntries(NODE_RADIO_KEYS.flatMap((k) => (typeof raw[k] === "string" && (raw[k] as string).length <= 12 && raw[k] !== "" ? [[k, raw[k]]] : []))),
        ...(typeof powerUnit === "string" && /^[a-zA-Z]{1,4}$/.test(powerUnit) ? { powerUnit } : {}),
        ...(typeof nodePreset === "string" && /^[a-z0-9-]{0,40}$/.test(nodePreset) ? { preset: nodePreset } : {}),
      }];
    });
  }
  return clean;
}

/** The encoded plan in a hash like "#mesh?plan=…", if it's for this tool. */
export function planFromHash(hash: string, toolId: string): string | undefined {
  const m = /^#([a-z]+)\?plan=([A-Za-z0-9_-]+)$/.exec(hash);
  return m && m[1] === toolId ? m[2] : undefined;
}

export interface SavedPlan extends Plan {
  name: string;
  savedAt: string;
}

/**
 * The plans saved on this device for one tool, kept in storage under a key per
 * tool. Every read is validated the same way a share link is, so a damaged or
 * edited entry is skipped instead of breaking the page.
 */
export function createPlanStore(storage: StorageLike, toolId: string, settingNames: string[]) {
  const key = `rf-toolkit:plans:${toolId}`;
  // Every saved plan for this tool, validated. Unreadable storage gives an empty list.
  const read = (): SavedPlan[] => {
    try {
      const value = JSON.parse(storage.getItem(key) ?? "[]");
      if (!Array.isArray(value)) return [];
      return value.flatMap((p): SavedPlan[] => {
        const plan = sanitizePlan(p, settingNames);
        return plan && typeof p.name === "string" ? [{ ...plan, name: p.name, savedAt: String(p.savedAt ?? "") }] : [];
      });
    } catch {
      setAside(storage, key);
      return [];
    }
  };
  // Stores the list. False when storage refused it, for example when it is full or blocked.
  const write = (plans: SavedPlan[]) => {
    try {
      storage.setItem(key, JSON.stringify(plans));
      return true;
    } catch {
      return false;
    }
  };
  return {
    list: read,
    /** Save or replace by name. False if storage refused it. */
    save(name: string, plan: Plan, now = new Date()): boolean {
      const rest = read().filter((p) => p.name !== name);
      return write([...rest, { ...plan, name, savedAt: now.toISOString() }].sort((a, b) => a.name.localeCompare(b.name)));
    },
    /** Deletes the plan with that name. */
    remove(name: string): void {
      write(read().filter((p) => p.name !== name));
    },
  };
}
