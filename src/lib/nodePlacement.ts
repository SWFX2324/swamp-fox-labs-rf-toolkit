// Node placement: where one more node would help a mesh most. Every node in a
// MANET forwards traffic, so the new node is just another node; what changes
// is which links exist. For a candidate spot, the new node's margin to each
// existing node is added to the mesh, and the mesh is judged again:
//
// - Join split groups: fewer groups that can't reach each other.
// - Firm up the weakest link: the weakest route between any two nodes gets
//   stronger (each route judged by its weakest link, taking the best route).
// - Bring routes within the hop limit: fewer pairs needing more hops than the
//   radios allow.
// - Connect a chosen node: that node reaches more of the mesh, or reaches it
//   over a stronger route.
//
// A link counts when its margin is 0 dB or more, as in the rest of the planner.

import { type LatLon, distanceBetweenM } from "./geo";
import type { Box } from "./relay";

export type PlacementGoal = "join" | "firm" | "hops" | "reach";

export interface LinkMargin {
  a: number;
  b: number;
  /** The weaker direction's margin, dB. */
  marginDb: number;
}

export interface PlacementContext {
  /** How many nodes the mesh has now. */
  n: number;
  links: LinkMargin[];
  /** Pairs may take at most this many hops, when the radios have a limit. */
  hopLimit?: number;
  /** The node to connect, for the "reach" goal. */
  target?: number;
}

export interface MeshMetrics {
  /** Groups of the existing nodes that can't reach each other. */
  groups: number;
  /** Which group each existing node is in. */
  groupOf: number[];
  /** The weakest best route between any two existing nodes, dB; −Infinity when the mesh is split. */
  worstDb: number;
  /** Pairs of existing nodes that can reach each other only in more hops than the limit. */
  overLimit: number;
  /** For the "reach" goal: how many other nodes the target reaches, and its weakest best route to them, dB. */
  targetReach: number;
  targetDb: number;
}

/**
 * The mesh judged as it stands, or with one more node whose margin to each
 * existing node is `extra` (NaN or below 0 dB where it has no link).
 */
export function meshMetrics(ctx: PlacementContext, extra?: ArrayLike<number>): MeshMetrics {
  const n = ctx.n;
  const m = extra ? n + 1 : n;
  // Best route strength between every pair: the strongest route's weakest link (widest path).
  const best = Array.from({ length: m }, () => new Float64Array(m).fill(Number.NEGATIVE_INFINITY));
  const adj = Array.from({ length: m }, () => [] as number[]);
  // Adds a usable link both ways.
  const link = (a: number, b: number, db: number) => {
    if (!(db >= 0)) return;
    if (db > best[a][b]) best[a][b] = best[b][a] = db;
    adj[a].push(b);
    adj[b].push(a);
  };
  for (const l of ctx.links) link(l.a, l.b, l.marginDb);
  if (extra) for (let i = 0; i < n; i++) link(n, i, extra[i]);
  for (let i = 0; i < m; i++) best[i][i] = Number.POSITIVE_INFINITY;
  for (let k = 0; k < m; k++)
    for (let i = 0; i < m; i++) {
      const ik = best[i][k];
      if (ik === Number.NEGATIVE_INFINITY) continue;
      for (let j = 0; j < m; j++) {
        const v = Math.min(ik, best[k][j]);
        if (v > best[i][j]) best[i][j] = v;
      }
    }

  // Groups: existing nodes that reach each other (the new node may join them).
  const groupOf = new Array<number>(n).fill(-1);
  let groups = 0;
  for (let i = 0; i < n; i++) {
    if (groupOf[i] >= 0) continue;
    for (let j = i; j < n; j++) if (groupOf[j] < 0 && best[i][j] > Number.NEGATIVE_INFINITY) groupOf[j] = groups;
    groups++;
  }

  let worstDb = Number.POSITIVE_INFINITY;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) worstDb = Math.min(worstDb, best[i][j]);
  if (n < 2) worstDb = Number.NEGATIVE_INFINITY;

  // Fewest hops between every pair, over usable links.
  let overLimit = 0;
  if (ctx.hopLimit) {
    for (let s = 0; s < n; s++) {
      const dist = new Array<number>(m).fill(Number.POSITIVE_INFINITY);
      dist[s] = 0;
      const queue = [s];
      for (let q = 0; q < queue.length; q++) {
        const u = queue[q];
        for (const v of adj[u]) if (dist[v] === Number.POSITIVE_INFINITY) {
          dist[v] = dist[u] + 1;
          queue.push(v);
        }
      }
      for (let t = s + 1; t < n; t++) if (Number.isFinite(dist[t]) && dist[t] > ctx.hopLimit) overLimit++;
    }
  }

  let targetReach = 0;
  let targetDb = Number.NEGATIVE_INFINITY;
  if (ctx.target !== undefined && ctx.target < n) {
    let weakest = Number.POSITIVE_INFINITY;
    for (let j = 0; j < n; j++) {
      if (j === ctx.target || best[ctx.target][j] === Number.NEGATIVE_INFINITY) continue;
      targetReach++;
      weakest = Math.min(weakest, best[ctx.target][j]);
    }
    if (targetReach) targetDb = weakest;
  }
  return { groups, groupOf, worstDb, overLimit, targetReach, targetDb };
}

export interface PlacementScore {
  /** Ranks spots: higher is better. */
  key: number;
  /** The figure the spot is shaded by, dB: the weakest link the goal leans on. */
  shadeDb: number;
}

/** A dB figure held to ±500 so it can sit below a whole-number rank in a key. */
const clampDb = (v: number) => Math.max(-500, Math.min(500, Number.isFinite(v) ? v : v > 0 ? 500 : -500));

/** The new node's weakest link among the strongest into each group it joins, dB. */
function bridgeDb(base: MeshMetrics, extra: ArrayLike<number>): number {
  const bestInto = new Map<number, number>();
  base.groupOf.forEach((g, i) => {
    if (extra[i] >= 0) bestInto.set(g, Math.max(bestInto.get(g) ?? Number.NEGATIVE_INFINITY, extra[i]));
  });
  return bestInto.size ? Math.min(...bestInto.values()) : Number.NEGATIVE_INFINITY;
}

/**
 * How much a new node at a spot helps toward a goal, or undefined when it
 * doesn't help. base is the mesh as it stands; extra is the new node's margin
 * to each existing node there.
 */
export function placementScore(goal: PlacementGoal, ctx: PlacementContext, base: MeshMetrics, extra: ArrayLike<number>): PlacementScore | undefined {
  const after = meshMetrics(ctx, extra);
  // No goal is worth splitting the mesh further; it can't, but guard anyway.
  if (after.groups > base.groups) return undefined;
  switch (goal) {
    case "join": {
      if (after.groups >= base.groups) return undefined;
      const shadeDb = bridgeDb(base, extra);
      return { key: (base.groups - after.groups) * 1000 + clampDb(shadeDb), shadeDb };
    }
    case "firm": {
      if (after.groups !== 1 || !(after.worstDb > base.worstDb + 0.5)) return undefined;
      return { key: clampDb(after.worstDb), shadeDb: after.worstDb };
    }
    case "hops": {
      if (!(after.overLimit < base.overLimit)) return undefined;
      const shadeDb = Number.isFinite(after.worstDb) ? after.worstDb : bridgeDb(base, extra);
      return { key: (base.overLimit - after.overLimit) * 1000 + clampDb(shadeDb), shadeDb };
    }
    case "reach": {
      if (ctx.target === undefined) return undefined;
      const more = after.targetReach > base.targetReach;
      if (!more && !(after.targetDb > base.targetDb + 0.5)) return undefined;
      return { key: after.targetReach * 1000 + clampDb(after.targetDb), shadeDb: after.targetDb };
    }
  }
}

/** The goal most worth working on: join a split mesh, then the hop limit, then firm up the weakest link. */
export function suggestedGoal(base: MeshMetrics): PlacementGoal {
  if (base.groups > 1) return "join";
  if (base.overLimit > 0) return "hops";
  return "firm";
}

/**
 * The area to search: the box around every node, widened on every side by
 * 30% of its larger side (at least 2 km), since the best spot is often a hill
 * a little outside the nodes.
 */
export function placementBox(nodes: LatLon[]): Box {
  let north = Number.NEGATIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let west = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  for (const p of nodes) {
    north = Math.max(north, p.lat);
    south = Math.min(south, p.lat);
    west = Math.min(west, p.lon);
    east = Math.max(east, p.lon);
  }
  const span = Math.max(distanceBetweenM({ lat: north, lon: west }, { lat: north, lon: east }), distanceBetweenM({ lat: north, lon: west }, { lat: south, lon: west }));
  const pad = Math.max(2000, 0.3 * span);
  const dLat = (pad / 6_371_000) * (180 / Math.PI);
  const dLon = dLat / Math.max(0.1, Math.cos((((north + south) / 2) * Math.PI) / 180));
  return { north: north + dLat, south: south - dLat, west: west - dLon, east: east + dLon };
}

/** The center of a cell in a box split into width by height cells, row by row from the north-west corner. */
export function cellCenter(box: Box, width: number, height: number, index: number): LatLon {
  const i = index % width;
  const j = Math.floor(index / width);
  return {
    lat: box.north - ((j + 0.5) / height) * (box.north - box.south),
    lon: box.west + ((i + 0.5) / width) * (box.east - box.west),
  };
}

/** The best few cells by key, at least minSpacingM apart, best first. */
export function topCells(box: Box, width: number, height: number, keys: Float32Array, count: number, minSpacingM: number): LatLon[] {
  const order: number[] = [];
  for (let k = 0; k < keys.length; k++) if (Number.isFinite(keys[k])) order.push(k);
  order.sort((x, y) => keys[y] - keys[x]);
  const picked: LatLon[] = [];
  for (const k of order) {
    if (picked.length >= count) break;
    const p = cellCenter(box, width, height, k);
    if (picked.some((q) => distanceBetweenM(q, p) < minSpacingM)) continue;
    picked.push(p);
  }
  return picked;
}
