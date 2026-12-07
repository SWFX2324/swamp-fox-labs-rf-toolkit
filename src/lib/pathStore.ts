// Terrain kept on the device so paths work without a connection: a small
// automatic cache of recent profiles, and paths the user saves by name.

import { setAside } from "./setAside";
import { type LatLon, formatLatLon } from "./geo";
import type { BuildingSpan } from "./buildings";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SavedPath {
  name: string;
  tx: LatLon;
  rx: LatLon;
  elevationsM: number[];
  /** Share of the profile from 1 m lidar, 0 when checked and none; missing when not checked yet. */
  lidar?: number;
  /** Buildings the path runs through; missing when not checked yet. */
  buildings?: BuildingSpan[];
  savedAt: string;
}

/** A kept profile and whether it was checked for lidar. */
export interface KeptProfile {
  elevationsM: number[];
  lidar?: number;
  buildings?: BuildingSpan[];
}

// v3 (entries may carry a lidar share): profiles sampled every 25 m from finer tiles (v2 every 90 m; v1 held Open-Meteo profiles).
const CACHE_KEY = "rf-toolkit:profile-cache-v3";
const SAVED_KEY = "rf-toolkit:saved-paths";
export const CACHE_LIMIT = 20;

/**
 * The cache key for a path between two pins. Coordinates are rounded to about
 * a meter, so a pin nudged by less than that still finds its saved profile.
 */
export function pathKey(tx: LatLon, rx: LatLon): string {
  return `${formatLatLon(tx)} > ${formatLatLon(rx)}`;
}

/** A stored list, or an empty one when it is missing, damaged or not a list. */
function read<T>(storage: StorageLike, key: string): T[] {
  try {
    const value = JSON.parse(storage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    if (key === SAVED_KEY) setAside(storage, key);
    return [];
  }
}

/** Stores a value as JSON. False when storage refused it. */
function write(storage: StorageLike, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // Full or blocked: work goes on, just not remembered.
  }
}

/**
 * Terrain profiles kept on the device: an automatic cache of the most recent
 * paths and the paths the user saved by name, so a path opens without a connection.
 */
export function createPathStore(storage: StorageLike) {
  type CacheEntry = KeptProfile & { key: string };

  const kept = (tx: LatLon, rx: LatLon): KeptProfile | undefined => {
    const key = pathKey(tx, rx);
    const found = read<SavedPath>(storage, SAVED_KEY).find((p) => pathKey(p.tx, p.rx) === key) ?? read<CacheEntry>(storage, CACHE_KEY).find((e) => e.key === key);
    return found && { elevationsM: found.elevationsM, lidar: found.lidar, buildings: found.buildings };
  };

  return {
    /** Elevations for this exact path, from the cache or a saved path. */
    lookup(tx: LatLon, rx: LatLon): number[] | undefined {
      return kept(tx, rx)?.elevationsM;
    },

    /** The kept profile for this exact path and whether it was checked for lidar. */
    kept,

    /**
     * Remember a fetched profile, keeping the most recent CACHE_LIMIT. With a
     * lidar check, a saved path between the same pins takes the new profile too.
     */
    remember(tx: LatLon, rx: LatLon, elevationsM: number[], lidar?: number): void {
      const key = pathKey(tx, rx);
      const all = read<CacheEntry>(storage, CACHE_KEY);
      const old = all.find((e) => e.key === key);
      const rest = all.filter((e) => e.key !== key);
      // Buildings don't depend on the terrain, so they stay.
      write(storage, CACHE_KEY, [{ key, elevationsM, lidar, buildings: old?.buildings }, ...rest].slice(0, CACHE_LIMIT));
      if (lidar === undefined) return;
      const saved = read<SavedPath>(storage, SAVED_KEY);
      if (saved.some((p) => pathKey(p.tx, p.rx) === key))
        write(storage, SAVED_KEY, saved.map((p) => (pathKey(p.tx, p.rx) === key ? { ...p, elevationsM, lidar } : p)));
    },

    /** Adds the buildings along a kept path (cached or saved), if it's kept. */
    noteBuildings(tx: LatLon, rx: LatLon, buildings: BuildingSpan[]): void {
      const key = pathKey(tx, rx);
      const cache = read<CacheEntry>(storage, CACHE_KEY);
      if (cache.some((e) => e.key === key)) write(storage, CACHE_KEY, cache.map((e) => (e.key === key ? { ...e, buildings } : e)));
      const saved = read<SavedPath>(storage, SAVED_KEY);
      if (saved.some((p) => pathKey(p.tx, p.rx) === key))
        write(storage, SAVED_KEY, saved.map((p) => (pathKey(p.tx, p.rx) === key ? { ...p, buildings } : p)));
    },

    /** Every path the user saved, sorted by name. */
    saved(): SavedPath[] {
      return read<SavedPath>(storage, SAVED_KEY);
    },

    /** Save or replace a path by name. Returns false if storage refused it. */
    save(path: Omit<SavedPath, "savedAt">, now = new Date()): boolean {
      const rest = read<SavedPath>(storage, SAVED_KEY).filter((p) => p.name !== path.name);
      const next = [...rest, { ...path, savedAt: now.toISOString() }].sort((a, b) => a.name.localeCompare(b.name));
      return write(storage, SAVED_KEY, next);
    },

    /** Deletes the saved path with that name. */
    remove(name: string): void {
      write(storage, SAVED_KEY, read<SavedPath>(storage, SAVED_KEY).filter((p) => p.name !== name));
    },
  };
}

