import { describe, expect, it } from "vitest";
import { ASSUMED_HEIGHT_M, type Building, buildingHeights, buildingSpans, decodeBuildings } from "./buildings";
import { type LatLon, distanceBetweenM } from "./geo";

// ---- A tiny vector tile writer, just enough for the decoder ----
const varint = (n: number): number[] => {
  const out: number[] = [];
  while (n > 127) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};
const zz = (n: number) => (n < 0 ? -2 * n - 1 : 2 * n);
const field = (num: number, bytes: number[]) => [...varint((num << 3) | 2), ...varint(bytes.length), ...bytes];
const str = (num: number, s: string) => field(num, [...new TextEncoder().encode(s)]);
const double = (v: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v, true);
  return [(3 << 3) | 1, ...b];
};
/** A square outline in tile units, with a render_height value index. */
const square = (x: number, y: number, size: number, valueIndex: number, keyIndex = 0) => {
  const geom = [(1 << 3) | 1, zz(x), zz(y), (3 << 3) | 2, zz(size), 0, 0, zz(size), zz(-size), 0, 7];
  return field(2, [...field(2, [keyIndex, valueIndex]), (3 << 3) | 0, 3, ...field(4, geom.flatMap(varint))]);
};
const tileWith = (layerName: string, features: number[][], values: number[][]) =>
  new Uint8Array(field(3, [...str(1, layerName), ...features.flat(), ...str(3, "render_height"), ...values.flatMap((v) => field(4, v)), (5 << 3) | 0, ...varint(4096)]));

describe("decodeBuildings", () => {
  const tile = { z: 14, x: 3393, y: 6200 };

  it("reads outlines and heights from the building layer", () => {
    const data = tileWith("building", [square(100, 100, 50, 0), square(1000, 1000, 50, 1)], [double(21.5), double(5)]);
    const b = decodeBuildings(data, tile);
    expect(b.length).toBe(2);
    expect(b[0].heightM).toBe(21.5);
    expect(b[0].rings[0].length).toBe(4);
    // Untagged buildings come as 5 m; they're taken as 7 m.
    expect(b[1].heightM).toBe(ASSUMED_HEIGHT_M);
    // Tile 3393/6200 at zoom 14 is near Boulder.
    expect(b[0].rings[0][0].lat).toBeGreaterThan(39.9);
    expect(b[0].rings[0][0].lon).toBeLessThan(-105.4);
  });

  it("ignores other layers", () => {
    expect(decodeBuildings(tileWith("water", [square(100, 100, 50, 0)], [double(9)]), tile)).toEqual([]);
  });
});

// A 1 km path due east, and square buildings on and beside it.
const a: LatLon = { lat: 40, lon: -105 };
const b: LatLon = { lat: 40, lon: -105 + 1000 / (111_320 * Math.cos((40 * Math.PI) / 180)) };
const M = 111_320;
const cos = Math.cos((40 * Math.PI) / 180);
/** A square building centred eastM along the path and northM off it, sideM wide. */
const box = (eastM: number, northM: number, sideM: number, heightM: number): Building => {
  const at = (e: number, n: number) => ({ lat: a.lat + n / M, lon: a.lon + e / (M * cos) });
  const h = sideM / 2;
  return { rings: [[at(eastM - h, northM - h), at(eastM + h, northM - h), at(eastM + h, northM + h), at(eastM - h, northM + h)]], heightM };
};

describe("buildingSpans", () => {
  it("finds where the path runs through each building", () => {
    const spans = buildingSpans(a, b, [box(300, 0, 20, 12), box(600, 0, 10, 30)]);
    expect(spans.length).toBe(2);
    expect(spans[0].fromM).toBeCloseTo(290, 0);
    expect(spans[0].toM).toBeCloseTo(310, 0);
    expect(spans[0].heightM).toBe(12);
    expect(spans[1].heightM).toBe(30);
  });

  it("leaves out buildings beside the path and ones holding a site", () => {
    expect(buildingSpans(a, b, [box(300, 30, 20, 12)])).toEqual([]);
    expect(buildingSpans(a, b, [box(0, 0, 20, 12), box(distanceBetweenM(a, b), 0, 20, 12)])).toEqual([]);
  });
});

describe("buildingHeights", () => {
  it("puts each building on the points inside it", () => {
    // 11 points, 100 m apart.
    const h = buildingHeights([{ fromM: 290, toM: 410, heightM: 12 }], 11, 1000);
    expect(h).toEqual([0, 0, 0, 12, 12, 0, 0, 0, 0, 0, 0]);
  });

  it("doesn't step over a building narrower than the spacing", () => {
    const h = buildingHeights([{ fromM: 620, toM: 630, heightM: 9 }], 11, 1000);
    expect(h[6]).toBe(9);
  });

  it("skips buildings near an end the Environment covers, and never raises the ends", () => {
    const spans = [
      { fromM: 20, toM: 40, heightM: 10 },
      { fromM: 960, toM: 1000, heightM: 10 },
    ];
    expect(buildingHeights(spans, 101, 1000, 50, 0)[3]).toBe(0);
    const h = buildingHeights(spans, 101, 1000, 0, 0);
    expect(h[3]).toBe(10);
    expect(h[100]).toBe(0);
  });
});
