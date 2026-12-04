// Packs the ITU data files the HF engine reads into public/hf/, gzipped, as .hfz so no web server labels them as compressed:
//   ionosMM.bin  → ionosMM.hfz   (src/lib/hf/ionosPack.ts)
//   COEFFMMW.txt → COEFFMMW.hfz  (P.372 noise)
//   "P1239-3 Decile Factors.txt" → P1239-3.hfz
// Run from the repo root: node tools/hf/pack.mjs
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { packIonos } from "../../src/lib/hf/ionosPack.ts";

const data = "vendor-hf/itu-r-hf/P533/Data";
const out = "public/hf";
mkdirSync(out, { recursive: true });
const gz = (bytes) => gzipSync(bytes, { level: 9 });
let total = 0;
const put = (name, bytes) => {
  writeFileSync(`${out}/${name}`, bytes);
  total += bytes.length;
  console.log(`${name.padEnd(18)} ${(bytes.length / 1048576).toFixed(2)} MB`);
};
for (let m = 1; m <= 12; m++) {
  const mm = String(m).padStart(2, "0");
  put(`ionos${mm}.hfz`, gz(packIonos(new Uint8Array(readFileSync(`${data}/ionos${mm}.bin`)))));
  put(`COEFF${mm}W.hfz`, gz(readFileSync(`${data}/COEFF${mm}W.txt`)));
}
put("P1239-3.hfz", gz(readFileSync(`${data}/P1239-3 Decile Factors.txt`)));
console.log(`total ${(total / 1048576).toFixed(1)} MB`);
