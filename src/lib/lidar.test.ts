import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchLidarProfile, fillGaps, lidarSampleCount, mayHaveLidar } from "./lidar";

describe("mayHaveLidar", () => {
  it("knows the US from elsewhere", () => {
    expect(mayHaveLidar({ lat: 40, lon: -105 }, { lat: 40.1, lon: -105 })).toBe(true);
    expect(mayHaveLidar({ lat: 21.3, lon: -157.8 }, { lat: 21.4, lon: -157.8 })).toBe(true);
    expect(mayHaveLidar({ lat: 48.85, lon: 2.35 }, { lat: 48.9, lon: 2.4 })).toBe(false);
  });
});

describe("lidarSampleCount", () => {
  it("takes one point per 5 m, between 32 and 2000", () => {
    expect(lidarSampleCount(100)).toBe(32);
    expect(lidarSampleCount(5000)).toBe(1001);
    expect(lidarSampleCount(50_000)).toBe(2000);
  });
});

describe("fillGaps", () => {
  it("fills between and beyond known heights", () => {
    const h = [NaN, 10, NaN, NaN, 40, NaN];
    expect(fillGaps(h)).toBe(true);
    expect(h).toEqual([10, 10, 20, 30, 40, 40]);
  });

  it("can't fill when nothing is known", () => {
    expect(fillGaps([NaN, NaN])).toBe(false);
  });
});

describe("fetchLidarProfile", () => {
  afterEach(() => vi.unstubAllGlobals());
  const points = (n: number) => Array.from({ length: n }, (_, i) => ({ lat: 40, lon: -105 + i * 1e-4 }));
  /** A service that answers each point with its index, at the given resolution, skipping some. */
  const service = (resolution: (i: number) => number, skip = (_i: number) => false) => {
    const calls: number[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const pts = JSON.parse(new URLSearchParams(init.body as URLSearchParams).get("geometry")!).points as number[][];
      calls.push(pts.length);
      const samples = pts.flatMap((_, i) => (skip(i) ? [] : [{ locationId: i, value: String(i + 0.04), resolution: resolution(i) }]));
      return new Response(JSON.stringify({ samples }));
    });
    return calls;
  };

  it("splits long paths into requests of 1000 and joins them in order", async () => {
    const calls = service(() => 1);
    const r = await fetchLidarProfile(points(2500));
    expect(calls).toEqual([1000, 1000, 500]);
    expect(r?.heights.length).toBe(2500);
    expect(r?.heights[1001]).toBe(1);
    expect(r?.lidarShare).toBe(1);
  });

  it("says how much of the path is lidar", async () => {
    service((i) => (i < 30 ? 1 : 10));
    expect((await fetchLidarProfile(points(40)))?.lidarShare).toBe(0.75);
  });

  it("gives nothing when no point is lidar", async () => {
    service(() => 10);
    expect(await fetchLidarProfile(points(40))).toBeUndefined();
  });

  it("fills a few missing points but not many", async () => {
    service(() => 1, (i) => i === 5);
    expect((await fetchLidarProfile(points(40)))?.heights[5]).toBe(5);
    service(() => 1, (i) => i % 2 === 0);
    expect(await fetchLidarProfile(points(40))).toBeUndefined();
  });

  it("treats an error answer as a failure", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: { code: 400 } })));
    await expect(fetchLidarProfile(points(40))).rejects.toThrow();
  });
});
