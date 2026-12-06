// Browser side of Terrain Tiles: download, decode with a canvas and cache
// tiles, then sample heights along a path. Shared by the terrain profile,
// Mesh Analysis and Coverage Analysis. The service worker also keeps the PNGs, so
// areas seen before work offline.

import type { LatLon } from "../lib/geo";
import { fetchWithRetry } from "../lib/errors";
import { Lru } from "../lib/lru";
import { ElevationGrid, type TileId, decodeTile, pathHeights, tileUrl, tilesForPoints, zoomForPoints } from "../lib/terrainTiles";

// Decoded tiles, the most recently used 300 (about 77 MB): an area seen again soon is decoded once.
const decoded = new Lru<string, Float32Array>(300);

/**
 * One terrain tile's heights: downloaded, drawn onto a canvas to read its pixel
 * colors, and decoded. Kept among the recently used tiles, so a tile is
 * usually decoded once. Throws when the download fails.
 */
export async function loadTile(tile: TileId, signal?: AbortSignal): Promise<Float32Array> {
  const key = `${tile.z}/${tile.x}/${tile.y}`;
  const cached = decoded.get(key);
  if (cached) return cached;
  const res = await fetchWithRetry(tileUrl(tile), signal);
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  const heights = decodeTile(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  decoded.set(key, heights);
  return heights;
}

/** Load tiles a few at a time, reporting progress. */
export async function loadTiles(
  tiles: TileId[],
  grid: ElevationGrid,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<void> {
  const queue = [...tiles];
  let done = 0;
  // Takes tiles off the shared queue until it is empty. Four of these run at
  // once, so downloads overlap without flooding the connection.
  const worker = async () => {
    while (queue.length) {
      const t = queue.shift()!;
      grid.set(t, await loadTile(t, signal));
      onProgress?.(++done, tiles.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

/** Ground heights in meters at each point, ready for a terrain profile. */
export async function fetchPathElevations(points: LatLon[], signal?: AbortSignal): Promise<number[]> {
  const z = zoomForPoints(points, 40);
  const grid = new ElevationGrid(z);
  await loadTiles(tilesForPoints(points, z), grid, { signal });
  return pathHeights(points.map((p) => grid.sample(p)));
}
