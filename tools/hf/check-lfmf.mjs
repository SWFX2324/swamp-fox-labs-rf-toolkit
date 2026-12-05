// Runs NTIA's LFMF test cases (extern/test-data/LFMF_Examples.csv) through the
// WebAssembly build and compares the basic transmission loss with NTIA's.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Module = require("../../vendor-hf/out/lfmf.cjs");
await new Promise((r) => (Module.calledRun ? r() : (Module.onRuntimeInitialized = r)));
const loss = Module.cwrap("lfmf_loss", "number", Array(8).fill("number").concat("number"));
const rows = readFileSync("vendor-hf/lfmf/extern/test-data/LFMF_Examples.csv", "utf8").trim().split(/\r?\n/).slice(1);
let bad = 0;
let worst = 0;
for (const line of rows) {
  const v = line.split(",").map(Number);
  const got = loss(...v.slice(0, 9));
  const rtn = v[9];
  if (rtn !== 0) {
    if (!Number.isNaN(got)) bad++;
    continue;
  }
  const d = Math.abs(got - v[10]);
  worst = Math.max(worst, d);
  if (d > 0.05) {
    bad++;
    console.log("differs:", line, "got", got.toFixed(2));
  }
}
console.log(`${rows.length} cases, ${bad} differ, largest gap ${worst.toFixed(3)} dB (NTIA lists to 0.1 dB)`);
process.exit(bad ? 1 : 0);
