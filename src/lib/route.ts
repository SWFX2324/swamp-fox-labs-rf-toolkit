// A route for comms on the move: a line of points, with checkpoints on it.
// Distances along the route are what the analysis works in; checkpoints are
// kept as points and snapped to the route, so editing the line keeps them.

import { type LatLon, distanceBetweenM } from "./geo";
import { EARTH_RADIUS_M } from "./horizon";

/** Running distance from the start to each point, meters. */
export function cumulative(points: LatLon[]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + distanceBetweenM(points[i - 1], points[i]));
  return out;
}

export const routeLengthM = (points: LatLon[]) => (points.length < 2 ? 0 : cumulative(points).at(-1)!);

/** The point a distance along the route; the ends past either end. */
export function pointAlong(points: LatLon[], d: number, cum = cumulative(points)): LatLon {
  if (!points.length) return { lat: 0, lon: 0 };
  if (d <= 0 || points.length === 1) return points[0];
  const total = cum.at(-1)!;
  if (d >= total) return points.at(-1)!;
  let i = 1;
  while (cum[i] < d) i++;
  const seg = cum[i] - cum[i - 1];
  const t = seg > 0 ? (d - cum[i - 1]) / seg : 0;
  const a = points[i - 1];
  const b = points[i];
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}

/** The nearest spot on the route to a point: its distance along, the spot, and how far off the route the point is. */
export function projectOnRoute(points: LatLon[], p: LatLon, cum = cumulative(points)): { d: number; at: LatLon; offM: number } {
  if (points.length < 2) return { d: 0, at: points[0] ?? p, offM: points[0] ? distanceBetweenM(points[0], p) : 0 };
  const mLat = (Math.PI / 180) * EARTH_RADIUS_M;
  let best = { d: 0, at: points[0], offM: Number.POSITIVE_INFINITY };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    // A flat local frame around a is close enough at segment scale.
    const mLon = mLat * Math.cos((a.lat * Math.PI) / 180);
    const bx = (b.lon - a.lon) * mLon;
    const by = (b.lat - a.lat) * mLat;
    const px = (p.lon - a.lon) * mLon;
    const py = (p.lat - a.lat) * mLat;
    const len2 = bx * bx + by * by;
    const t = len2 > 0 ? Math.min(1, Math.max(0, (px * bx + py * by) / len2)) : 0;
    const off = Math.hypot(px - t * bx, py - t * by);
    if (off < best.offM) {
      best = { d: cum[i - 1] + t * (cum[i] - cum[i - 1]), at: { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }, offM: off };
    }
  }
  return best;
}

/** Evenly spaced points along the route, start and end included. */
export function sampleRoute(points: LatLon[], stepM: number): { d: number; at: LatLon }[] {
  const cum = cumulative(points);
  const total = cum.at(-1) ?? 0;
  if (points.length < 2 || !(total > 0)) return points.slice(0, 1).map((at) => ({ d: 0, at }));
  const n = Math.max(1, Math.ceil(total / Math.max(1, stepM)));
  return Array.from({ length: n + 1 }, (_, i) => {
    const d = (total * i) / n;
    return { d, at: pointAlong(points, d, cum) };
  });
}

/**
 * Where to work out coverage along the route: the start, the end, every
 * checkpoint, and even steps between, at most `max` in all. Spots closer than
 * a third of a step to one already kept are dropped, checkpoints winning.
 */
export function coveragePositions(points: LatLon[], checkpointsM: number[], max = 40): number[] {
  const total = routeLengthM(points);
  if (!(total > 0)) return points.length ? [0] : [];
  const fixed = [0, total, ...checkpointsM.filter((d) => d >= 0 && d <= total)];
  const steps = Math.max(1, max - fixed.length);
  const stepM = Math.max(100, total / steps);
  const kept = [...new Set(fixed.map((d) => Math.round(d)))];
  for (let d = stepM; d < total; d += stepM) {
    if (kept.every((k) => Math.abs(k - d) > stepM / 3)) kept.push(Math.round(d));
  }
  return kept.sort((a, b) => a - b).slice(0, Math.max(max, fixed.length));
}
