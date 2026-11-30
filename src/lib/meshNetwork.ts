// How a mesh behaves as a network, beyond each link on its own:
//
// - Weak points: nodes whose loss would split the mesh, and how many routes
//   between other nodes pass through each one. These come straight from the
//   links, with no assumptions about traffic.
// - Routes as paths: the best route between every pair, hop by hop, so traffic
//   can be followed through the mesh.
// - Network load: how busy the air gets around each node for a pattern of
//   traffic. Every transmission keeps the channel busy at every node that can
//   hear it, not just the one it's sent to, and a radio carries user data at
//   only part of its over-the-air rate (the protocol efficiency). The result is
//   an estimate: real radios schedule the channel in their own ways, and some
//   reuse it between groups that can't hear each other.

/** A usable link between two nodes. */
export type Edge = [number, number];

export interface WeakPoints {
  /** Nodes whose loss would split the mesh, each with the nodes it would cut off from the largest group left. */
  cutters: { node: number; cutOff: number[] }[];
  /** How many routes between other pairs pass through each node (fewest hops). */
  through: number[];
  /** How many pairs have a route at all. */
  routed: number;
}

/** Groups of the given nodes that reach each other over the edges, largest first. */
function groupsOf(nodes: number[], edges: Edge[]): number[][] {
  const inSet = new Set(nodes);
  const adj = new Map<number, number[]>(nodes.map((v) => [v, []]));
  for (const [a, b] of edges) {
    if (!inSet.has(a) || !inSet.has(b)) continue;
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const start of nodes) {
    if (seen.has(start)) continue;
    const group = [start];
    seen.add(start);
    for (let q = 0; q < group.length; q++)
      for (const v of adj.get(group[q])!) if (!seen.has(v)) {
        seen.add(v);
        group.push(v);
      }
    out.push(group.sort((x, y) => x - y));
  }
  return out.sort((x, y) => y.length - x.length || x[0] - y[0]);
}

/** The single points of failure and the busiest relays, over usable links. */
export function weakPoints(n: number, edges: Edge[]): WeakPoints {
  const all = Array.from({ length: n }, (_, i) => i);
  const before = groupsOf(all, edges);
  const groupOf = new Map<number, number>();
  before.forEach((g, gi) => g.forEach((v) => groupOf.set(v, gi)));
  const cutters: WeakPoints["cutters"] = [];
  for (const node of all) {
    const rest = all.filter((v) => v !== node);
    const own = rest.filter((v) => groupOf.get(v) === groupOf.get(node));
    if (own.length < 2) continue;
    const after = groupsOf(own, edges);
    if (after.length > 1) cutters.push({ node, cutOff: after.slice(1).flat().sort((x, y) => x - y) });
  }

  // Fewest-hop routes, one per pair, and the nodes each passes through.
  const adj = Array.from({ length: n }, () => [] as number[]);
  for (const [a, b] of edges) {
    adj[a].push(b);
    adj[b].push(a);
  }
  const through = new Array<number>(n).fill(0);
  let routed = 0;
  for (let s = 0; s < n; s++) {
    const prev = new Array<number>(n).fill(-1);
    prev[s] = s;
    const queue = [s];
    for (let q = 0; q < queue.length; q++)
      for (const v of adj[queue[q]]) if (prev[v] < 0) {
        prev[v] = queue[q];
        queue.push(v);
      }
    for (let t = s + 1; t < n; t++) {
      if (prev[t] < 0) continue;
      routed++;
      for (let v = prev[t]; v !== s; v = prev[v]) through[v]++;
    }
  }
  return { cutters, through, routed };
}

/** A link with the data rate it holds, kbps. */
export interface RatedEdge {
  a: number;
  b: number;
  kbps: number;
}

/**
 * The best route between every pair as a list of nodes, start to end, using
 * at most maxHops hops; undefined where there's none. On a shared channel the
 * best route spends the least airtime (lowest sum of 1/rate); otherwise it has
 * the fastest slowest hop. Matches bestRoutes in radioPresets.
 */
export function routePaths(n: number, links: RatedEdge[], maxHops: number, sharedChannel = true): (number[] | undefined)[][] {
  const hopsAllowed = Math.max(1, Math.min(maxHops, Math.max(1, n - 1)));
  const better = (x: number, y: number) => (sharedChannel ? x < y : x > y);
  const combine = (path: number, edge: number) => (sharedChannel ? path + 1 / edge : Math.min(path, edge));
  const start = sharedChannel ? 0 : Number.POSITIVE_INFINITY;
  type Cell = { score: number; path: number[] } | undefined;
  return Array.from({ length: n }, (_, s) => {
    let cur: Cell[] = Array.from({ length: n }, (_, i) => (i === s ? { score: start, path: [s] } : undefined));
    const best: Cell[] = [...cur];
    for (let k = 0; k < hopsAllowed; k++) {
      const next: Cell[] = [...cur];
      for (const { a, b, kbps } of links) {
        if (!(kbps > 0)) continue;
        for (const [u, v] of [
          [a, b],
          [b, a],
        ]) {
          const from = cur[u];
          if (!from || from.path.includes(v)) continue;
          const score = combine(from.score, kbps);
          const there = next[v];
          if (!there || better(score, there.score) || (score === there.score && from.path.length + 1 < there.path.length)) {
            next[v] = { score, path: [...from.path, v] };
          }
        }
      }
      cur = next;
      for (let i = 0; i < n; i++) {
        const c = cur[i];
        const b = best[i];
        if (c && (!b || better(c.score, b.score) || (c.score === b.score && c.path.length < b.path.length))) best[i] = c;
      }
    }
    return best.map((c, t) => (c && t !== s ? c.path : undefined));
  });
}

/** One stream of traffic: from one node to another at a rate, kbps. */
export interface Flow {
  from: number;
  to: number;
  kbps: number;
}

export interface LoadResult {
  /** Share of airtime busy at each node, 0 to 1 or more. */
  load: number[];
  /** Flows with no route. */
  unrouted: Flow[];
}

/**
 * How busy the air gets at each node for a set of flows sent along the given
 * routes. Each hop's transmission takes flow ÷ (hop rate × efficiency) of the
 * airtime, and that airtime is busy at the sender and at every node that hears
 * it. hears(i, j) says whether node i hears node j's transmissions at all.
 */
export function flowLoad(
  n: number,
  flows: Flow[],
  paths: (number[] | undefined)[][],
  rateOf: (a: number, b: number) => number,
  hears: (i: number, j: number) => boolean,
  efficiency: number,
): LoadResult {
  const load = new Array<number>(n).fill(0);
  const unrouted: Flow[] = [];
  for (const f of flows) {
    if (!(f.kbps > 0) || f.from === f.to) continue;
    const path = paths[f.from]?.[f.to];
    if (!path) {
      unrouted.push(f);
      continue;
    }
    for (let h = 0; h + 1 < path.length; h++) {
      const tx = path[h];
      const airtime = f.kbps / (rateOf(tx, path[h + 1]) * efficiency);
      for (let x = 0; x < n; x++) if (x === tx || hears(x, tx)) load[x] += airtime;
    }
  }
  return { load, unrouted };
}

/**
 * How busy the air gets at each node for a voice net: one talker at a time,
 * and every node in the talker's group sends the voice on once, at the
 * ladder's slowest (most robust) rate, as a flooded broadcast would.
 */
export function voiceNetLoad(
  n: number,
  members: number[],
  voiceKbps: number,
  broadcastKbps: number,
  hears: (i: number, j: number) => boolean,
  efficiency: number,
): number[] {
  const load = new Array<number>(n).fill(0);
  if (!(voiceKbps > 0) || !(broadcastKbps > 0) || members.length < 2) return load;
  const airtime = voiceKbps / (broadcastKbps * efficiency);
  for (const tx of members) for (let x = 0; x < n; x++) if (x === tx || hears(x, tx)) load[x] += airtime;
  return load;
}

/**
 * The time for one packet to cross a route, ms: each hop's fixed delay plus
 * the packet's time on the air at each hop's rate (user data at the protocol
 * efficiency).
 */
export function routeLatencyMs(path: number[], rateOf: (a: number, b: number) => number, hopDelayMs: number, efficiency: number, packetBits = 12_000): number {
  let ms = 0;
  for (let h = 0; h + 1 < path.length; h++) ms += hopDelayMs + packetBits / (rateOf(path[h], path[h + 1]) * efficiency);
  return ms;
}
