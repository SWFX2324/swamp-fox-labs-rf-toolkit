/// <reference lib="webworker" />
// Runs the ITU-R HF engine (ITURHFProp: P.533 and P.372, compiled to
// WebAssembly from the ITU's C code) off the page's thread. Each request is an
// ITURHFProp input file; the reply is its report. The data the engine reads is
// fetched from hf/ the first time a month is needed, kept by the service
// worker for offline use, unpacked (lib/hf/ionosPack.ts) and held in the
// engine's in-memory file system.

import createModule, { type HfEngineModule } from "./engine/iturhfprop.mjs";
import wasmUrl from "./engine/iturhfprop.wasm?url";
import { unpackIonos } from "./ionosPack";

export interface HfRequest {
  id: number;
  /** An ITURHFProp input file; DataFilePath is set here. */
  input: string;
  /** Months the input covers, 1 to 12, so their data is loaded first. */
  months: number[];
  /** Antenna pattern files the input names, by the path it uses. */
  files?: Record<string, string>;
}

export type HfReply = { id: number; ok: true; report: string; log: string } | { id: number; ok: false; error: string; log: string };

const DATA = "/data/";
let log: string[] = [];
/** Unpacked data files by name, kept between runs. */
const data = new Map<string, Uint8Array>();
/** The engine, compiled once. */
let compiled: Promise<WebAssembly.Module> | undefined;

const base = new URL(`${import.meta.env.BASE_URL}hf/`, self.location.origin);

/** A gzipped data file from hf/, unzipped. */
async function fetchGz(name: string): Promise<Uint8Array> {
  const res = await fetch(new URL(name, base));
  if (!res.ok || !res.body) throw new Error(`Couldn't load ${name} (${res.status}).`);
  const unzipped = res.body.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(unzipped).arrayBuffer());
}

/** Loads a data file once. */
async function ensure(name: string, load: () => Promise<Uint8Array>) {
  if (!data.has(name)) data.set(name, await load());
}

/**
 * A fresh engine for one run. ITURHFProp was written to run once and exit, and
 * it keeps state between calls, so each run gets its own instance of the
 * compiled module (fast) with the data written into its file system.
 */
async function freshEngine(): Promise<HfEngineModule> {
  compiled ??= WebAssembly.compileStreaming(fetch(wasmUrl));
  const mod = await compiled;
  const m = await createModule({
    instantiateWasm: (imports, done) => {
      void WebAssembly.instantiate(mod, imports).then((inst) => done(inst, mod));
      return {};
    },
    print: (t) => log.push(t),
    printErr: (t) => log.push(t),
  });
  m.FS.mkdir(DATA);
  for (const [name, bytes] of data) m.FS.writeFile(DATA + name, bytes);
  return m;
}

async function run(req: HfRequest): Promise<HfReply> {
  log = [];
  await ensure("P1239-3 Decile Factors.txt", () => fetchGz("P1239-3.hfz"));
  for (const month of req.months) {
    const mm = String(month).padStart(2, "0");
    await ensure(`ionos${mm}.bin`, async () => unpackIonos(await fetchGz(`ionos${mm}.hfz`)));
    await ensure(`COEFF${mm}W.txt`, () => fetchGz(`COEFF${mm}W.hfz`));
  }
  // Keep the shared file and the months asked for now; drop other months to save memory.
  for (const name of data.keys()) {
    const mm = /^(?:ionos|COEFF)(\d\d)/.exec(name)?.[1];
    if (mm && !req.months.includes(Number(mm))) data.delete(name);
  }
  const m = await freshEngine();
  for (const [path, text] of Object.entries(req.files ?? {})) {
    // Make the folders a file sits in.
    let dir = "";
    for (const part of path.split("/").slice(1, -1)) {
      dir += `/${part}`;
      if (!m.FS.analyzePath(dir).exists) m.FS.mkdir(dir);
    }
    m.FS.writeFile(path, text);
  }
  const input = `${req.input.replace(/^\s*DataFilePath\s+.*$/m, "")}\nDataFilePath "${DATA}"\n`;
  m.FS.writeFile("/in.txt", input);
  let code = 0;
  try {
    code = m.callMain(["-s", "/in.txt", "/out.txt"]);
  } catch (e) {
    // The ITU code calls exit() on some errors.
    const status = (e as { status?: number }).status;
    if (status === undefined) throw e;
    code = status;
  }
  if (!m.FS.analyzePath("/out.txt").exists) return { id: req.id, ok: false, error: `The engine stopped (code ${code}).`, log: log.join("\n") };
  return { id: req.id, ok: true, report: m.FS.readFile("/out.txt", { encoding: "utf8" }), log: log.join("\n") };
}

self.onmessage = async (e: MessageEvent<HfRequest>) => {
  let reply: HfReply;
  try {
    reply = await run(e.data);
  } catch (err) {
    reply = { id: e.data.id, ok: false, error: (err as Error).message || String(err), log: log.join("\n") };
  }
  self.postMessage(reply);
};
