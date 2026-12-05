// App Health's self-test: tries the parts that have to work offline on this
// device (the HF engine, terrain, the 3D view, GPS) and says which do. Run on a
// tap, since GPS asks for permission.

import type { ReadyStatus } from "./readiness";
import { TERRAIN_CACHE } from "../lib/offlineArea";
import { decodeTile } from "../lib/terrainTiles";
import { savedHfMonths } from "../lib/hf/hfData";
import { parseReport, runInput } from "../lib/hf/hfEngine";
import { HF_MODES, buildInput } from "../lib/hf/hfPlan";
import wasmUrl from "../lib/hf/engine/iturhfprop.wasm?url";

export interface TestResult {
  label: string;
  status: ReadyStatus;
  text: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Rejects after ms. */
const within = <T,>(ms: number, p: Promise<T>) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);

/** The HF engine: a short real prediction from a saved month, or at least the engine loading. */
async function testHf(): Promise<TestResult> {
  const label = "HF engine";
  try {
    const saved = await savedHfMonths();
    if (!saved.length) {
      await within(30_000, WebAssembly.compileStreaming(fetch(wasmUrl)));
      return { label, status: "warn", text: "Loads, but no month is saved, so it can't predict offline." };
    }
    const now = new Date().getMonth() + 1;
    const month = saved.includes(now) ? now : saved[0]!;
    const input = buildInput({
      tx: { lat: 35, lon: -82 }, rx: { lat: 34, lon: -82 }, year: new Date().getFullYear(), month, ssn: 50, powerW: 20, freqsMHz: [5],
      mode: HF_MODES[0]!, noise: "RURAL", txGainDbi: 0, rxGainDbi: 0, reliabilityPct: 90,
    });
    const { report } = await within(60_000, runInput(input, [month]));
    return parseReport(report).length
      ? { label, status: "ok", text: `Ran a prediction from saved ${MONTHS[month - 1]} data.` }
      : { label, status: "warn", text: "Ran, but gave no answer." };
  } catch {
    return { label, status: "warn", text: navigator.onLine ? "Didn't run on this device." : "Didn't load. Open the HF Planner once while online." };
  }
}

/** Terrain: decodes one saved tile into heights. */
async function testTerrain(): Promise<TestResult> {
  const label = "Terrain";
  try {
    const cache = await caches.open(TERRAIN_CACHE);
    const [req] = await cache.keys();
    if (!req) return { label, status: "none", text: "None saved to test." };
    const blob = await (await cache.match(req))!.blob();
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0);
    const heights = decodeTile(ctx.getImageData(0, 0, bmp.width, bmp.height).data);
    const ok = heights.length > 0 && heights.every((h) => Number.isFinite(h) && h > -12_000 && h < 9_000);
    return ok ? { label, status: "ok", text: "Saved terrain reads correctly." } : { label, status: "warn", text: "A saved tile didn't read correctly. Download the area again." };
  } catch {
    return { label, status: "warn", text: "Saved terrain couldn't be read." };
  }
}

/** The 3D view needs WebGL 2. */
function test3d(): TestResult {
  const label = "3D view";
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    return gl ? { label, status: "ok", text: "Supported." } : { label, status: "warn", text: "Not supported on this device. The 2D maps still work." };
  } catch {
    return { label, status: "warn", text: "Not supported on this device. The 2D maps still work." };
  }
}

/** GPS: one fresh fix and how close it is. */
function testGps(): Promise<TestResult> {
  const label = "GPS";
  if (!navigator.geolocation) return Promise.resolve({ label, status: "warn", text: "Not available in this browser." });
  return new Promise((done) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const m = Math.round(pos.coords.accuracy);
        done(m <= 50 ? { label, status: "ok", text: `Fix to within ${m} m.` } : { label, status: "warn", text: `Fix only to within ${m} m. Go outside or wait for a better fix.` });
      },
      (err) =>
        done({
          label,
          status: "warn",
          text: err.code === err.PERMISSION_DENIED ? "Location is blocked. Allow it for this site in the browser's settings." : "No fix. Try again outside.",
        }),
      { enableHighAccuracy: true, timeout: 30_000, maximumAge: 0 },
    );
  });
}

/** Runs every test; onResult reports each as it finishes, in order. */
export async function runSelfTest(onResult: (results: (TestResult | undefined)[]) => void): Promise<void> {
  const results: (TestResult | undefined)[] = [undefined, undefined, undefined, undefined];
  const tests: (() => Promise<TestResult> | TestResult)[] = [testHf, testTerrain, test3d, testGps];
  onResult(results);
  await Promise.all(
    tests.map(async (t, i) => {
      results[i] = await t();
      onResult(results);
    }),
  );
}

/** The tests' names, in order, for showing them while they run. */
export const SELF_TEST_LABELS = ["HF engine", "Terrain", "3D view", "GPS"];
