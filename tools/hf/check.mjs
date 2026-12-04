// Runs the ITU's reference cases (ITURHFProp/Bin/*.in) through the Node build
// of the engine and compares every number with the ITU's own output (*.out).
// Header lines with build dates and versions are skipped.
//
//   node tools/hf/check.mjs            with the ITU's data files as shipped
//   node tools/hf/check.mjs --packed   with public/hf/, unpacked as the app does
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { unpackIonos } from "../../src/lib/hf/ionosPack.ts";

const root = resolve(import.meta.dirname, "../..");
const vendor = join(root, "vendor-hf");
const bin = join(vendor, "itu-r-hf/ITURHFProp/Bin");
const slash = (p) => p.replaceAll(String.fromCharCode(92), "/");
const packed = process.argv.includes("--packed");
let data = join(vendor, "itu-r-hf/P533/Data");
if (packed) {
  // Unpack public/hf/ the same way the app's worker does.
  data = join(vendor, "unpacked");
  mkdirSync(data, { recursive: true });
  const hf = join(root, "public/hf");
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, "0");
    writeFileSync(join(data, `ionos${mm}.bin`), unpackIonos(new Uint8Array(gunzipSync(readFileSync(join(hf, `ionos${mm}.hfz`))))));
    writeFileSync(join(data, `COEFF${mm}W.txt`), gunzipSync(readFileSync(join(hf, `COEFF${mm}W.hfz`))));
  }
  writeFileSync(join(data, "P1239-3 Decile Factors.txt"), gunzipSync(readFileSync(join(hf, "P1239-3.hfz"))));
}
const run = join(vendor, "run");
mkdirSync(run, { recursive: true });
const engine = join(vendor, "out/iturhfprop.cjs");
const skip = /Ver |Analysis Prepared|ITURHFProp|P533\)|P372\)/;
const nums = (line) => (line.match(/-?\d+\.?\d*(?:e[-+]?\d+)?/gi) ?? []).map(Number);

let failed = 0;
for (const f of readdirSync(bin).filter((n) => n.endsWith(".in"))) {
  const name = f.replace(/\.in$/, "");
  const expected = join(bin, `${name}.out`);
  if (!existsSync(expected)) continue;
  const input = readFileSync(join(bin, f), "utf8")
    .replace(/DataFilePath\s+"[^"]*"/, `DataFilePath "${slash(data)}/"`)
    .replace(/(\w+AntFilePath\s+")(?!ISOTROPIC)([^"]*)"/g, (_, a, p) => `${a}${slash(resolve(bin, slash(p)))}"`);
  const inPath = join(run, `${name}.in`);
  const outPath = join(run, `${name}.out`);
  writeFileSync(inPath, input);
  const t0 = Date.now();
  try {
    execFileSync(process.execPath, [engine, "-s", inPath, outPath], { stdio: "pipe" });
  } catch (e) {
    failed++;
    console.log(`${name}: FAILED TO RUN ${String(e.stderr || e.stdout || e).slice(0, 300)}`);
    continue;
  }
  const ms = Date.now() - t0;
  const a = readFileSync(expected, "utf8").split(/\r?\n/).filter((l) => !skip.test(l));
  const b = existsSync(outPath) ? readFileSync(outPath, "utf8").split(/\r?\n/).filter((l) => !skip.test(l)) : [];
  let diffs = 0;
  let maxAbs = 0;
  let firstBad = "";
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = nums(a[i] ?? "");
    const y = nums(b[i] ?? "");
    const bad = () => {
      diffs++;
      firstBad ||= `line ${i + 1}: "${(a[i] ?? "").trim()}" vs "${(b[i] ?? "").trim()}"`;
    };
    if (x.length !== y.length) {
      bad();
      continue;
    }
    x.forEach((v, k) => {
      const d = Math.abs(v - y[k]);
      maxAbs = Math.max(maxAbs, d);
      if (d > 0) bad();
    });
  }
  if (diffs) failed++;
  console.log(`${name}: ${a.length} lines, ${diffs ? `${diffs} numbers differ (largest gap ${maxAbs})` : "match"}, ${ms} ms${firstBad ? `\n   first: ${firstBad}` : ""}`);
}
process.exit(failed ? 1 : 0);
