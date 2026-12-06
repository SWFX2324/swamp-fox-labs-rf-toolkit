// Runs the Ready check: is the app itself available offline, is an update
// waiting, will the browser keep saved maps, and are the terrain (and, on
// Auto, land-cover) tiles each plan needs on this device. Shared by the Ready
// check page and the top-bar flag.

import releaseNotes from "../releaseNotes.json";
import { IMAGERY_CACHE, LAND_COVER_CACHE, type OfflineTile, SENTINEL_URL, TERRAIN_CACHE, USGS_URL } from "../lib/offlineArea";
import { landCoverUrl } from "../lib/landCover";
import { createPathStore } from "../lib/pathStore";
import {
  type ReadyPlan,
  coverageTerrainTiles,
  landCoverAreaTiles,
  landCoverPointTiles,
  coarsePathTerrainTiles,
  pathTerrainTiles,
  readCoveragePlan,
  readLinkPlan,
  readMeshPlan,
  readPlanPlan,
} from "../lib/readiness";
import { type TileId, tileUrl, tilesForPoints } from "../lib/terrainTiles";
import type { LatLon } from "../lib/geo";
import { hfPlanMonth, savedHfMonths } from "../lib/hf/hfData";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type ReadyStatus = "ok" | "warn" | "none";

/** One line of the check. */
export interface ReadyRow {
  id: string;
  label: string;
  status: ReadyStatus;
  text: string;
  /** True when a warning here means the app won't work offline as planned; false for a note. */
  blocking: boolean;
  /** Where to go to fix it. */
  href?: string;
}

export interface ReadyReport {
  rows: ReadyRow[];
  /** Warnings that stop the plans working offline. */
  problems: number;
  /** Warnings worth knowing that don't. */
  notes: number;
  /** True when the browser could protect saved maps but hasn't yet. */
  canPersist: boolean;
  /** The tiles the plans still need, for Save everything. */
  missing: OfflineTile[];
  /** The HF Planner's month, when its data isn't saved. */
  hfMissing?: number;
}

/** localStorage, or a stand-in that holds nothing when storage is blocked. */
const storage = {
  getItem: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: () => {},
};

/** Looks tile addresses up in one cache, remembering answers for this run. */
function cacheLookup(name: string): (url: string) => Promise<boolean> {
  let cache: Promise<Cache | undefined> | undefined;
  const known = new Map<string, Promise<boolean>>();
  return (url) => {
    cache ??= typeof caches === "undefined" ? Promise.resolve(undefined) : caches.open(name).catch(() => undefined);
    let hit = known.get(url);
    if (!hit) {
      hit = cache.then(async (c) => !!(c && (await c.match(url))));
      known.set(url, hit);
    }
    return hit;
  };
}

/** How many of these tiles are missing; adds each missing one to collect, for cache, when given. */
async function missing(tiles: TileId[], has: (url: string) => Promise<boolean>, url: (t: TileId) => string, collect?: { cache: string; into: OfflineTile[] }): Promise<number> {
  const found = await Promise.all(tiles.map((t) => has(url(t))));
  let gone = 0;
  found.forEach((f, i) => {
    if (f) return;
    gone++;
    collect?.into.push({ url: url(tiles[i]!), cache: collect.cache });
  });
  return gone;
}

/** Sentinel imagery around a point: the tile it's in and its neighbors, at each zoom a save keeps near it. */
function imageryAround(p: LatLon): OfflineTile[] {
  const out: OfflineTile[] = [];
  for (const z of [10, 11, 12, 13, 14]) {
    const [t] = tilesForPoints([p], z);
    const n = 2 ** z;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const y = t.y + dy;
        if (y < 0 || y >= n) continue;
        const x = (((t.x + dx) % n) + n) % n;
        out.push({ url: SENTINEL_URL.replace("{z}", String(z)).replace("{y}", String(y)).replace("{x}", String(x)), cache: IMAGERY_CACHE });
      }
  }
  return out;
}

/** "1 path" or "3 paths". */
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Whether a path works offline: "fine" with its full-detail tiles, "coarse"
 * with only the coarser ones saved map areas keep (it still works), or
 * "missing". When the fine tiles are missing they're added to collect, so
 * Save everything brings the path up to full detail.
 */
async function pathTerrain(a: LatLon, b: LatLon, terrain: (url: string) => Promise<boolean>, collect?: { cache: string; into: OfflineTile[] }): Promise<"fine" | "coarse" | "missing"> {
  if (!(await missing(pathTerrainTiles(a, b), terrain, tileUrl, collect))) return "fine";
  return (await missing(coarsePathTerrainTiles(a, b), terrain, tileUrl)) ? "missing" : "coarse";
}

/** How many of these paths have neither kept heights nor the terrain tiles to work offline. */
export async function pathsMissingTerrain(list: { a: LatLon; b: LatLon }[]): Promise<number> {
  const terrain = cacheLookup(TERRAIN_CACHE);
  const paths = createPathStore(storage);
  let short = 0;
  for (const p of list) {
    if (paths.lookup(p.a, p.b)) continue;
    if ((await pathTerrain(p.a, p.b, terrain)) === "missing") short++;
  }
  return short;
}

/** Runs every check. */
export async function checkReadiness(): Promise<ReadyReport> {
  const terrain = cacheLookup(TERRAIN_CACHE);
  const landCover = cacheLookup(LAND_COVER_CACHE);
  const imagery = cacheLookup(IMAGERY_CACHE);
  const paths = createPathStore(storage);
  const rows: ReadyRow[] = [];
  const need: OfflineTile[] = [];
  const terrainNeed = { cache: TERRAIN_CACHE, into: need };
  const landNeed = { cache: LAND_COVER_CACHE, into: need };

  // The app itself: served by its offline worker, and whether an update waits.
  const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
  const reg = sw ? await sw.getRegistration().catch(() => undefined) : undefined;
  rows.push(
    sw?.controller
      ? { id: "app", label: "App", status: "ok", text: "Works offline.", blocking: true }
      : { id: "app", label: "App", status: "warn", text: "Not saved for offline yet. Reload once while online.", blocking: true },
  );
  const version = releaseNotes.releases[0]?.version ?? "";
  rows.push(
    reg?.waiting
      ? { id: "update", label: "Version", status: "warn", text: `${version}. An update is waiting: tap Update in the top bar before you go.`, blocking: false }
      : { id: "update", label: "Version", status: "ok", text: version, blocking: false },
  );

  // Storage: whether the browser may clear saved maps when space runs low.
  const persisted = (await navigator.storage?.persisted?.().catch(() => false)) ?? false;
  let used = "";
  try {
    const est = await navigator.storage?.estimate?.();
    if (est?.usage) used = ` About ${Math.max(1, Math.round(est.usage / 1e6))} MB saved.`;
  } catch {
    // No estimate in this browser.
  }
  rows.push(
    persisted
      ? { id: "storage", label: "Storage", status: "ok", text: `Saved maps are kept.${used}`, blocking: false }
      : { id: "storage", label: "Storage", status: "warn", text: `The browser may clear saved maps when space runs low.${used}`, blocking: false },
  );

  // A plan's terrain and land cover. Paths already kept on the device need no tiles.
  const planRow = async (id: string, label: string, href: string, plan: ReadyPlan | undefined, empty: string): Promise<ReadyRow> => {
    if (!plan) return { id, label, status: "none", text: empty, blocking: true, href };
    const problems: string[] = [];
    let done = "";
    if (plan.area) {
      const tiles = coverageTerrainTiles(plan.area.sites, plan.area.radiusM);
      const gone = await missing(tiles, terrain, tileUrl, terrainNeed);
      if (gone) problems.push(`Terrain missing: ${gone} of ${count(tiles.length, "tile")}.`);
      else done = `Terrain saved for ${plan.area.sites.length > 1 ? `all ${plan.area.sites.length} sites` : "the area"}.`;
    } else {
      let short = 0;
      let coarse = 0;
      for (const p of plan.paths) {
        if (paths.lookup(p.a, p.b)) continue;
        const state = await pathTerrain(p.a, p.b, terrain, terrainNeed);
        if (state === "missing") short++;
        if (state === "coarse") coarse++;
      }
      const n = plan.paths.length;
      const lower = coarse ? (n === 1 ? " Coarser detail; Save everything for full." : ` ${coarse} at coarser detail; Save everything for full.`) : "";
      if (short) problems.push(n === 1 ? "Terrain missing for the path." : `Terrain missing for ${short} of ${n} paths.`);
      else done = (n === 1 ? "Terrain saved for the path." : `Terrain saved for all ${n} paths.`) + lower;
    }
    if (plan.auto) {
      const tiles = plan.area ? landCoverAreaTiles(plan.area.sites, plan.area.radiusM) : landCoverPointTiles(plan.points);
      const gone = await missing(tiles, landCover, landCoverUrl, landNeed);
      if (gone) problems.push("Land cover for Auto environment missing.");
    }
    return problems.length
      ? { id, label, status: "warn", text: problems.join(" "), blocking: true, href }
      : { id, label, status: "ok", text: done, blocking: true, href };
  };
  const link = readLinkPlan(storage);
  const coverage = readCoveragePlan(storage);
  const mesh = readMeshPlan(storage);
  const whole = readPlanPlan(storage);
  rows.push(
    await planRow("plan", "Net Planner", "#plan", whole, "No nets with two or more stations."),
    await planRow("link", "Link", "#link", link, "No link placed."),
    await planRow("coverage", "Coverage", "#coverage", coverage, "No site placed."),
    await planRow("mesh", "Mesh", "#mesh", mesh, "Fewer than 2 nodes placed."),
  );

  // The HF Planner needs its month's ionosphere data; App Health's HF card saves it.
  const hfMonth = hfPlanMonth(storage.getItem);
  if (hfMonth === undefined) rows.push({ id: "hf", label: "HF Planner", status: "none", text: "Stations not placed.", blocking: true });
  else
    rows.push(
      (await savedHfMonths()).includes(hfMonth)
        ? { id: "hf", label: "HF Planner", status: "ok", text: `${MONTHS[hfMonth - 1]} data saved.`, blocking: true }
        : { id: "hf", label: "HF Planner", status: "warn", text: `${MONTHS[hfMonth - 1]} data not saved.`, blocking: true },
    );

  // The satellite map under every point, at any of the zooms a save keeps. A note: plans still calculate without it.
  // Every point once, even when two plans share it.
  const points: LatLon[] = [
    ...new Map([...(whole?.points ?? []), ...(link?.points ?? []), ...(coverage?.points ?? []), ...(mesh?.points ?? [])].map((p) => [`${p.lat.toFixed(5)},${p.lon.toFixed(5)}`, p])).values(),
  ];
  if (points.length) {
    const fill = (template: string, t: TileId) => template.replace("{z}", String(t.z)).replace("{y}", String(t.y)).replace("{x}", String(t.x));
    let bare = 0;
    for (const p of points) {
      let seen = false;
      for (const z of [12, 13, 14]) {
        const [t] = tilesForPoints([p], z);
        if ((await imagery(fill(SENTINEL_URL, t))) || (await imagery(fill(USGS_URL, t)))) {
          seen = true;
          break;
        }
      }
      if (!seen) {
        bare++;
        need.push(...imageryAround(p));
      }
    }
    rows.push(
      bare
        ? { id: "imagery", label: "Satellite map", status: "warn", text: `Not saved around ${count(bare, "point")}. Plans still calculate; the map shows blank there.`, blocking: false }
        : { id: "imagery", label: "Satellite map", status: "ok", text: "Saved around every point.", blocking: false },
    );
  }

  const problems = rows.filter((r) => r.status === "warn" && r.blocking).length;
  const notes = rows.filter((r) => r.status === "warn" && !r.blocking).length;
  // Each tile once.
  const missingTiles = [...new Map(need.map((t) => [t.url, t])).values()];
  const hfMissing = rows.some((r) => r.id === "hf" && r.status === "warn") ? hfMonth : undefined;
  return { rows, problems, notes, canPersist: !persisted && !!navigator.storage?.persist, missing: missingTiles, hfMissing };
}
