// 1 m lidar terrain for a Link path, from the USGS 3D Elevation Program (US
// and territories only). The service mosaics its best data at each point and
// says how fine it was, so a path can be part lidar and part 10 m elevation.
// It's slow (10 to 30 s per path), so Link shows the tile profile first and
// swaps this in when it arrives.

import { ServerError, fetchWithRetry } from "./errors";
import type { LatLon } from "./geo";

const SAMPLES_URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples";
/** Points the service answers per request. */
export const POINTS_PER_REQUEST = 1000;
/** Most points along one path: two requests at once (the service queues more). */
const MAX_POINTS = 2 * POINTS_PER_REQUEST;
/** Points at this resolution or finer count as 1 m lidar. */
const LIDAR_RESOLUTION_M = 1.5;
/** More points than this with no data and the profile isn't used. */
const MAX_MISSING_SHARE = 0.1;

/** Rough boxes around the US and its territories, where 3DEP has data. */
const US_BOXES: [south: number, north: number, west: number, east: number][] = [
  [24, 50, -125, -66], // lower 48
  [51, 72, -180, -129], // Alaska
  [18.5, 22.5, -161, -154], // Hawaii
  [17.5, 18.6, -68, -64.5], // Puerto Rico, Virgin Islands
  [13, 21, 144, 146.5], // Guam, Northern Marianas
  [-14.6, -14, -171, -168], // American Samoa
];

/** True when either end of the path is somewhere 3DEP might cover. */
export function mayHaveLidar(a: LatLon, b: LatLon): boolean {
  return [a, b].some((p) => US_BOXES.some(([s, n, w, e]) => p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e));
}

/** Points along a path for lidar: one every 5 m, up to 2000 (paths past 10 km more sparsely). */
export function lidarSampleCount(distanceM: number): number {
  return Math.min(MAX_POINTS, Math.max(32, Math.ceil(distanceM / 5) + 1));
}

export interface LidarProfile {
  heights: number[];
  /** Share of the points that came from 1 m lidar, 0 to 1. */
  lidarShare: number;
}

interface Sample {
  locationId: number;
  value: string;
  resolution?: number;
}

/** One request's heights, NaN where the service has none, and which were lidar. */
async function fetchBatch(points: LatLon[], signal?: AbortSignal): Promise<{ heights: number[]; lidar: boolean[] }> {
  const body = new URLSearchParams({
    geometry: JSON.stringify({ points: points.map((p) => [+p.lon.toFixed(6), +p.lat.toFixed(6)]), spatialReference: { wkid: 4326 } }),
    geometryType: "esriGeometryMultipoint",
    returnFirstValueOnly: "true",
    interpolation: "RSP_BilinearInterpolation",
    outFields: "",
    f: "json",
  });
  // A form post needs no extra permission check from the browser.
  const res = await fetchWithRetry(SAMPLES_URL, signal, { timeoutMs: 45_000, init: { method: "POST", body } });
  const data = (await res.json()) as { samples?: Sample[]; error?: { code?: number } };
  if (data.error || !Array.isArray(data.samples)) throw new ServerError(data.error?.code ?? 500);
  const heights = points.map(() => NaN);
  const lidar = points.map(() => false);
  for (const s of data.samples) {
    const v = Number(s.value);
    if (!(s.locationId >= 0 && s.locationId < points.length) || !Number.isFinite(v)) continue;
    heights[s.locationId] = v;
    lidar[s.locationId] = (s.resolution ?? Infinity) <= LIDAR_RESOLUTION_M;
  }
  return { heights, lidar };
}

/** Fills NaN gaps in place, straight across from the heights on either side. False when every height is missing. */
export function fillGaps(h: number[]): boolean {
  let prev = -1;
  for (let i = 0; i <= h.length; i++) {
    if (i < h.length && Number.isNaN(h[i])) continue;
    if (prev < 0 && i === h.length && i > 0) return false;
    for (let j = prev + 1; j < i; j++) h[j] = prev < 0 ? h[i] : i === h.length ? h[prev] : h[prev] + ((h[i] - h[prev]) * (j - prev)) / (i - prev);
    prev = i;
  }
  return true;
}

/**
 * Heights along the points from 3DEP, rounded to 0.1 m. Undefined when no
 * point is 1 m lidar or too many have no data, so the tile profile stays.
 */
export async function fetchLidarProfile(points: LatLon[], signal?: AbortSignal): Promise<LidarProfile | undefined> {
  const batches: LatLon[][] = [];
  for (let i = 0; i < points.length; i += POINTS_PER_REQUEST) batches.push(points.slice(i, i + POINTS_PER_REQUEST));
  const parts = await Promise.all(batches.map((b) => fetchBatch(b, signal)));
  const heights = parts.flatMap((p) => p.heights);
  const lidarCount = parts.reduce((n, p) => n + p.lidar.filter(Boolean).length, 0);
  const missing = heights.filter(Number.isNaN).length;
  if (!lidarCount || missing > heights.length * MAX_MISSING_SHARE || !fillGaps(heights)) return undefined;
  return { heights: heights.map((v) => Math.round(v * 10) / 10), lidarShare: lidarCount / heights.length };
}
