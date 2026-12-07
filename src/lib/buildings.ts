// Buildings along a Link path, from OpenStreetMap outlines in OpenFreeMap's
// vector tiles (zoom 14, heights from the map's height and levels tags). The
// terrain under a path is bare earth, so buildings the path crosses are added
// on top of it, as solid blocks from the ground to the roof.
//
// Most outlines have no height tagged; the tiles then give 5 m, which is low
// for a two-story house, so anything at or under 5 m is taken as 7 m.

import { ServerError, fetchWithRetry } from "./errors";
import { type LatLon, distanceBetweenM, samplePath } from "./geo";
import { type TileId, tilesForPoints } from "./terrainTiles";

export const BUILDING_ZOOM = 14;
const TILEJSON_URL = "https://tiles.openfreemap.org/planet";
/** Most tiles one path may need (a path of roughly 30 to 60 km). */
export const MAX_BUILDING_TILES = 40;
/** Height taken for a building with none tagged, meters. */
export const ASSUMED_HEIGHT_M = 7;
/** The tiles' height for an untagged building. */
const UNTAGGED_HEIGHT_M = 5;
/**
 * How far from an antenna the Environment setting's clutter correction already
 * covers the buildings around it (P.2108's street-width geometry), meters.
 */
export const NEAR_SITE_M = 50;

export interface Building {
  /** Outline rings; holes and extra parts are rings too (inside is by the even-odd rule). */
  rings: LatLon[][];
  heightM: number;
}

/** Where the path runs through one building: meters from Site A, and the roof height above the ground. */
export interface BuildingSpan {
  fromM: number;
  toM: number;
  heightM: number;
}

// ---- Vector tile decoding (Mapbox Vector Tile 2.1, building layer only) ----

class Reader {
  pos = 0;
  constructor(readonly buf: Uint8Array) {}
  get done() {
    return this.pos >= this.buf.length;
  }
  varint(): number {
    let r = 0;
    let s = 1;
    let b: number;
    do {
      b = this.buf[this.pos++];
      r += (b & 0x7f) * s;
      s *= 128;
    } while (b & 0x80);
    return r;
  }
  bytes(): Uint8Array {
    const n = this.varint();
    const v = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.varint();
    else if (wire === 5) this.pos += 4;
    else throw new Error("Unreadable map tile");
  }
}

const zigzag = (n: number) => (n % 2 ? -(n + 1) / 2 : n / 2);

/** A tile value message: a number, a string or a true/false. */
function readValue(buf: Uint8Array): number | string | boolean | undefined {
  const r = new Reader(buf);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let v: number | string | boolean | undefined;
  while (!r.done) {
    const tag = r.varint();
    const field = tag >> 3;
    const wire = tag & 7;
    if (field === 1) v = new TextDecoder().decode(r.bytes());
    else if (field === 2) {
      v = view.getFloat32(r.pos, true);
      r.pos += 4;
    } else if (field === 3) {
      v = view.getFloat64(r.pos, true);
      r.pos += 8;
    } else if (field === 4 || field === 5) v = r.varint();
    else if (field === 6) v = zigzag(r.varint());
    else if (field === 7) v = r.varint() !== 0;
    else r.skip(wire);
  }
  return v;
}

/** Packed numbers. */
function packed(buf: Uint8Array): number[] {
  const r = new Reader(buf);
  const out: number[] = [];
  while (!r.done) out.push(r.varint());
  return out;
}

/** A tile point to latitude and longitude. */
function toLatLon(tile: TileId, extent: number, px: number, py: number): LatLon {
  const n = 2 ** tile.z;
  const lon = ((tile.x + px / extent) / n) * 360 - 180;
  const yy = Math.PI * (1 - (2 * (tile.y + py / extent)) / n);
  return { lat: (Math.atan(Math.sinh(yy)) * 180) / Math.PI, lon };
}

/** Polygon rings from a feature's drawing commands. */
function rings(geometry: number[], tile: TileId, extent: number): LatLon[][] {
  const out: LatLon[][] = [];
  let ring: LatLon[] = [];
  let x = 0;
  let y = 0;
  let i = 0;
  while (i < geometry.length) {
    const cmd = geometry[i] & 7;
    const count = geometry[i] >> 3;
    i++;
    if (cmd === 7) {
      if (ring.length > 2) out.push(ring);
      ring = [];
      continue;
    }
    for (let k = 0; k < count; k++) {
      x += zigzag(geometry[i++]);
      y += zigzag(geometry[i++]);
      if (cmd === 1 && ring.length) {
        if (ring.length > 2) out.push(ring);
        ring = [];
      }
      ring.push(toLatLon(tile, extent, x, y));
    }
  }
  if (ring.length > 2) out.push(ring);
  return out;
}

/** The buildings in one vector tile, with roof heights (see ASSUMED_HEIGHT_M). */
export function decodeBuildings(data: ArrayBuffer | Uint8Array, tile: TileId): Building[] {
  const r = new Reader(data instanceof Uint8Array ? data : new Uint8Array(data));
  const out: Building[] = [];
  while (!r.done) {
    const tag = r.varint();
    if (tag >> 3 !== 3 || (tag & 7) !== 2) {
      r.skip(tag & 7);
      continue;
    }
    const layer = new Reader(r.bytes());
    let name = "";
    let extent = 4096;
    const keys: string[] = [];
    const values: (number | string | boolean | undefined)[] = [];
    const features: Uint8Array[] = [];
    while (!layer.done) {
      const t = layer.varint();
      const field = t >> 3;
      if (field === 1) name = new TextDecoder().decode(layer.bytes());
      else if (field === 2) features.push(layer.bytes());
      else if (field === 3) keys.push(new TextDecoder().decode(layer.bytes()));
      else if (field === 4) values.push(readValue(layer.bytes()));
      else if (field === 5) extent = layer.varint();
      else layer.skip(t & 7);
    }
    if (name !== "building") continue;
    for (const f of features) {
      const fr = new Reader(f);
      let tags: number[] = [];
      let type = 0;
      let geometry: number[] = [];
      while (!fr.done) {
        const t = fr.varint();
        const field = t >> 3;
        if (field === 2) tags = packed(fr.bytes());
        else if (field === 3) type = fr.varint();
        else if (field === 4) geometry = packed(fr.bytes());
        else fr.skip(t & 7);
      }
      if (type !== 3) continue;
      const props: Record<string, unknown> = {};
      for (let k = 0; k + 1 < tags.length; k += 2) props[keys[tags[k]]] = values[tags[k + 1]];
      // An outline whose parts are mapped separately: the parts carry the heights.
      if (props.hide_3d === true) continue;
      const h = Number(props.render_height);
      const ringsOut = rings(geometry, tile, extent);
      if (ringsOut.length) out.push({ rings: ringsOut, heightM: Number.isFinite(h) && h > UNTAGGED_HEIGHT_M ? h : ASSUMED_HEIGHT_M });
    }
  }
  return out;
}

// ---- Where a path crosses buildings ----

/**
 * The stretches of the path from a to b that run through buildings. A building
 * that holds either site is left out: the antenna is on or in it, and its
 * height above the ground already says so.
 */
export function buildingSpans(a: LatLon, b: LatLon, buildings: Building[]): BuildingSpan[] {
  const total = distanceBetweenM(a, b);
  if (!(total > 0)) return [];
  // Flat meters around Site A: fine for the few tens of km a path with buildings runs.
  const cosLat = Math.cos((a.lat * Math.PI) / 180);
  const M = 111_320;
  const xy = (p: LatLon): [number, number] => [(p.lon - a.lon) * cosLat * M, (p.lat - a.lat) * M];
  // The path itself, one point about every 20 m, so the great circle's curve is followed.
  const line = samplePath(a, b, Math.min(2000, Math.max(2, Math.ceil(total / 20) + 1))).map(xy);
  const segs = line.length - 1;
  const [bx, by] = line[segs];
  const ux = bx / Math.hypot(bx, by);
  const uy = by / Math.hypot(bx, by);
  const out: BuildingSpan[] = [];
  for (const bld of buildings) {
    const rs = bld.rings.map((r) => r.map(xy));
    // Quick skip: well off to the side of the path, or beyond either end.
    let minS = Infinity;
    let maxS = -Infinity;
    let minN = Infinity;
    let maxN = -Infinity;
    for (const r of rs)
      for (const [x, y] of r) {
        const s = x * ux + y * uy;
        const n = -x * uy + y * ux;
        minS = Math.min(minS, s);
        maxS = Math.max(maxS, s);
        minN = Math.min(minN, n);
        maxN = Math.max(maxN, n);
      }
    const len = Math.hypot(bx, by);
    if (maxS < -1 || minS > len + 1 || minN > 200 || maxN < -200) continue;
    // Each crossing of an outline edge, as a fraction along the path.
    const lo = Math.max(0, Math.floor(((minS - 5) / len) * segs) - 1);
    const hi = Math.min(segs, Math.ceil(((maxS + 5) / len) * segs) + 1);
    const ts: number[] = [];
    for (let i = lo; i < hi; i++) {
      const [px, py] = line[i];
      const [qx, qy] = line[i + 1];
      for (const r of rs)
        for (let j = 0; j < r.length; j++) {
          const [cx, cy] = r[j];
          const [dx, dy] = r[(j + 1) % r.length];
          const den = (qx - px) * (dy - cy) - (qy - py) * (dx - cx);
          if (den === 0) continue;
          const t = ((cx - px) * (dy - cy) - (cy - py) * (dx - cx)) / den;
          const u = ((cx - px) * (qy - py) - (cy - py) * (qx - px)) / den;
          if (t >= 0 && t < 1 && u >= 0 && u < 1) ts.push((i + t) / segs);
        }
    }
    const inside = (p: [number, number]) => rs.reduce((n, r) => n + (pointInRing(p, r) ? 1 : 0), 0) % 2 === 1;
    if (inside(line[0]) || inside(line[segs])) continue;
    ts.sort((p, q) => p - q);
    for (let k = 0; k + 1 < ts.length; k += 2) {
      out.push({ fromM: round1(ts[k] * total), toM: round1(ts[k + 1] * total), heightM: round1(bld.heightM) });
    }
  }
  return out.sort((p, q) => p.fromM - q.fromM);
}

const round1 = (v: number) => Math.round(v * 10) / 10;

function pointInRing([x, y]: [number, number], r: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i];
    const [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Building heights above the ground at each of n evenly spaced profile points.
 * A building narrower than the spacing still lands on its nearest point, so it
 * isn't stepped over. Within skipNearTxM / skipNearRxM of an end (where the
 * Environment setting already counts the buildings) they're left out, and the
 * end points themselves are always bare.
 */
export function buildingHeights(spans: BuildingSpan[], n: number, distanceM: number, skipNearTxM = 0, skipNearRxM = 0): number[] {
  const h = new Array<number>(n).fill(0);
  if (n < 3 || !(distanceM > 0)) return h;
  const step = distanceM / (n - 1);
  const from = Math.max(skipNearTxM, 0);
  const to = distanceM - Math.max(skipNearRxM, 0);
  for (const s of spans) {
    const a = Math.max(s.fromM, from);
    const b = Math.min(s.toM, to);
    if (a > b) continue;
    let hit = false;
    for (let i = Math.max(1, Math.ceil(a / step)); i <= Math.min(n - 2, Math.floor(b / step)); i++) {
      h[i] = Math.max(h[i], s.heightM);
      hit = true;
    }
    if (!hit) {
      const i = Math.min(n - 2, Math.max(1, Math.round((a + b) / 2 / step)));
      h[i] = Math.max(h[i], s.heightM);
    }
  }
  return h;
}

// ---- Download ----

let tileUrlTemplate: Promise<string> | undefined;

/** The current tile address pattern (the tile set is rebuilt and renamed every week or so). */
function template(signal?: AbortSignal): Promise<string> {
  tileUrlTemplate ??= fetchWithRetry(TILEJSON_URL, signal)
    .then((r) => r.json())
    .then((j: { tiles?: string[] }) => {
      const t = j.tiles?.[0];
      if (!t) throw new ServerError(500);
      return t;
    })
    .catch((err) => {
      tileUrlTemplate = undefined;
      throw err;
    });
  return tileUrlTemplate;
}

/** Tiles a path needs for its buildings. */
export function buildingTiles(a: LatLon, b: LatLon): TileId[] {
  const d = distanceBetweenM(a, b);
  return tilesForPoints(samplePath(a, b, Math.max(2, Math.ceil(d / 200) + 1)), BUILDING_ZOOM);
}

/**
 * The buildings the path from a to b runs through. Undefined when the path
 * needs more than MAX_BUILDING_TILES tiles.
 */
export async function fetchBuildingSpans(a: LatLon, b: LatLon, signal?: AbortSignal): Promise<BuildingSpan[] | undefined> {
  const tiles = buildingTiles(a, b);
  if (tiles.length > MAX_BUILDING_TILES) return undefined;
  const t = await template(signal);
  const all = await Promise.all(
    tiles.map(async (tile) => {
      const url = t.replace("{z}", String(tile.z)).replace("{x}", String(tile.x)).replace("{y}", String(tile.y));
      const res = await fetchWithRetry(url, signal);
      return decodeBuildings(await res.arrayBuffer(), tile);
    }),
  );
  // A building on a tile edge is in both tiles: keep one of each outline.
  const seen = new Set<string>();
  const unique = all.flat().filter((bld) => {
    const p = bld.rings[0][0];
    const key = `${p.lat.toFixed(6)},${p.lon.toFixed(6)},${bld.rings[0].length},${bld.heightM}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return buildingSpans(a, b, unique);
}
