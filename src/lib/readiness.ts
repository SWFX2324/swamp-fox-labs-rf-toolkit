// What the Ready check looks for before going offline: the plans on this
// device (Link, Coverage and Mesh, as last left) and the exact terrain and
// land-cover tiles each one's calculation will ask for. The page then looks
// each tile up in the device's caches. A path whose heights are already kept
// (the Link and Mesh pages keep recent and saved paths) needs no tiles.

import { AUTO_ENVIRONMENT, LAND_COVER_POINT_ZOOM } from "./landCover";
import { type LatLon, distanceBetweenM, parseLatLon, samplePath } from "./geo";
import { sampleCount } from "./profile";
import { AREA_MAX_ZOOM, MAX_ZOOM, type TileId, chooseZoom, tilesCovering, tilesForPoints, zoomForPoints } from "./terrainTiles";
import type { StorageLike } from "./pathStore";
import { parseCoordinates } from "./coords";
import { loadPlan, planPaths } from "./plan";

/** The terrain tiles a terrain profile between two points loads, as Link and Mesh fetch them. */
export function pathTerrainTiles(a: LatLon, b: LatLon, maxZoom = MAX_ZOOM): TileId[] {
  const points = samplePath(a, b, sampleCount(distanceBetweenM(a, b)));
  return tilesForPoints(points, zoomForPoints(points, 40, maxZoom));
}

/** The coarser tiles a path falls back to offline: the zoom saved map areas keep. */
export const coarsePathTerrainTiles = (a: LatLon, b: LatLon) => pathTerrainTiles(a, b, AREA_MAX_ZOOM);

/** The terrain tiles a Coverage run loads: one zoom for every site's circle, as Coverage picks it. */
export function coverageTerrainTiles(sites: LatLon[], radiusM: number): TileId[] {
  if (!sites.length || !(radiusM > 0)) return [];
  const z = chooseZoom(sites[0], radiusM, 36);
  return unique(sites.flatMap((s) => tilesCovering(s, radiusM, z)));
}

/** The land-cover tiles for looking up the ground at these points (Auto environment). */
export function landCoverPointTiles(points: LatLon[]): TileId[] {
  return points.length ? tilesForPoints(points, LAND_COVER_POINT_ZOOM) : [];
}

/** The land-cover tiles over a whole circle, for Coverage on Auto. */
export function landCoverAreaTiles(sites: LatLon[], radiusM: number): TileId[] {
  return unique(sites.flatMap((s) => tilesCovering(s, radiusM, LAND_COVER_POINT_ZOOM)));
}

/** Tiles with duplicates dropped. */
function unique(tiles: TileId[]): TileId[] {
  const seen = new Map<string, TileId>();
  for (const t of tiles) seen.set(`${t.z}/${t.x}/${t.y}`, t);
  return [...seen.values()];
}

/** A path between two named points. */
export interface PlanPath {
  a: LatLon;
  b: LatLon;
}

/** One tool's plan as the Ready check sees it. */
export interface ReadyPlan {
  /** Every point in the plan (sites, pins, nodes). */
  points: LatLon[];
  /** Terrain profiles the plan needs (Link and Mesh). */
  paths: PlanPath[];
  /** Coverage's circle: the sites and radius. */
  area?: { sites: LatLon[]; radiusM: number };
  /** True when the plan's environment is Auto, so it needs land cover too. */
  auto: boolean;
}

/** A saved JSON object, or an empty one when it's missing or unreadable. */
function readJson(storage: StorageLike, key: string): Record<string, unknown> {
  try {
    const v = JSON.parse(storage.getItem(key) ?? "{}");
    return typeof v === "object" && v && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** A point from saved {lat, lon}, or undefined. */
function asPoint(v: unknown): LatLon | undefined {
  const p = v as { lat?: unknown; lon?: unknown } | null;
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) ? { lat: Number(p.lat), lon: Number(p.lon) } : undefined;
}

/** A coordinate as saved from a pin: "lat, lon" decimal. */
function asTypedPoint(v: unknown): LatLon | undefined {
  return typeof v === "string" ? parseLatLon(v) : undefined;
}

/** Link's plan: its pins (A, B and an optional relay) and the paths between them. */
export function readLinkPlan(storage: StorageLike): ReadyPlan | undefined {
  const pins = readJson(storage, "rf-toolkit:terrain");
  const tx = asTypedPoint(pins.tx);
  const rx = asTypedPoint(pins.rx);
  const relay = asTypedPoint(pins.relay);
  if (!tx || !rx) return undefined;
  const paths = relay ? [{ a: tx, b: relay }, { a: relay, b: rx }] : [{ a: tx, b: rx }];
  const auto = readJson(storage, "rf-toolkit:link-budget").environment === AUTO_ENVIRONMENT;
  return { points: relay ? [tx, relay, rx] : [tx, rx], paths, auto };
}

/** Mesh's plan: its nodes and every pair at least 50 m apart, as Mesh loads them. */
export function readMeshPlan(storage: StorageLike): ReadyPlan | undefined {
  const saved = readJson(storage, "rf-toolkit:mesh");
  const nodes = (Array.isArray(saved.nodes) ? saved.nodes : []).map(asPoint).filter((p): p is LatLon => !!p);
  if (nodes.length < 2) return undefined;
  const paths: PlanPath[] = [];
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) if (distanceBetweenM(nodes[i], nodes[j]) >= 50) paths.push({ a: nodes[i], b: nodes[j] });
  const settings = (saved.settings ?? {}) as Record<string, unknown>;
  return { points: nodes, paths, auto: settings.environment === AUTO_ENVIRONMENT };
}

/** The Plan page's plan: every site, and every path its nets need. */
export function readPlanPlan(storage: StorageLike): ReadyPlan | undefined {
  const plan = loadPlan(storage);
  const paths = planPaths(plan);
  if (!paths.length) return undefined;
  return { points: plan.sites.map((s) => ({ lat: s.lat, lon: s.lon })), paths, auto: false };
}

const METERS_PER: Record<string, number> = { mi: 1609.344, km: 1000 };

/**
 * Coverage's plan: Site A, any extra sites and the radius. A radius left at
 * its default is read as 6 miles, the larger of the two defaults, so the check
 * never looks at less ground than the run will.
 */
export function readCoveragePlan(storage: StorageLike): ReadyPlan | undefined {
  const state = readJson(storage, "rf-toolkit:coverage");
  const site = typeof state.site === "string" ? (parseCoordinates(state.site) ?? undefined) : undefined;
  if (!site) return undefined;
  let extras: LatLon[] = [];
  try {
    const raw = JSON.parse(storage.getItem("rf-toolkit:coverage-sites") ?? "[]");
    extras = (Array.isArray(raw) ? raw : []).map(asPoint).filter((p): p is LatLon => !!p).slice(0, 4);
  } catch {
    // Unreadable extra sites: check Site A alone.
  }
  const radius = Number(state.radius ?? 6);
  const unit = typeof state.radiusUnit === "string" && state.radiusUnit in METERS_PER ? state.radiusUnit : "mi";
  const radiusM = Math.min(80_000, Math.max(500, (radius > 0 ? radius : 6) * METERS_PER[unit]));
  const sites = [site, ...extras];
  return { points: sites, paths: [], area: { sites, radiusM }, auto: state.environment === AUTO_ENVIRONMENT };
}
