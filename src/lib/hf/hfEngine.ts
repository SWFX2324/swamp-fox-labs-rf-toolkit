// The page's side of the ITU-R HF engine: one worker, started on first use,
// that runs ITURHFProp input files and returns their reports in order.

import type { HfReply, HfRequest } from "./hfWorker";

let worker: Worker | undefined;
let nextId = 1;
const pending = new Map<number, { resolve: (r: HfReply) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

/** One run's limit, ms: a run takes seconds, plus a first download of a month's data (about 7 MB) on a slow signal. */
export const HF_RUN_TIMEOUT_MS = 300_000;

/** Stops the worker and fails every run waiting on it; the next run starts a fresh one. */
function resetWorker(err: Error): void {
  worker?.terminate();
  worker = undefined;
  for (const p of pending.values()) {
    clearTimeout(p.timer);
    p.reject(err);
  }
  pending.clear();
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./hfWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<HfReply>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(e.data.id);
      p.resolve(e.data);
    };
    // The worker failed to load or crashed (for example, out of memory).
    worker.onerror = (e) => {
      e.preventDefault();
      resetWorker(new Error("The HF engine stopped on this device."));
    };
    worker.onmessageerror = () => resetWorker(new Error("The HF engine stopped on this device."));
  }
  return worker;
}

/** Runs an ITURHFProp input file; resolves with the report text, or rejects with the engine's error. */
export function runInput(input: string, months: number[], files?: Record<string, string>): Promise<{ report: string; log: string }> {
  const id = nextId++;
  const req: HfRequest = { id, input, months, files };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resetWorker(new Error("The HF engine took too long and was stopped.")), HF_RUN_TIMEOUT_MS);
    pending.set(id, {
      resolve: (r) => (r.ok ? resolve({ report: r.report, log: r.log }) : reject(Object.assign(new Error(r.error), { log: r.log }))),
      reject,
      timer,
    });
    try {
      getWorker().postMessage(req);
    } catch (err) {
      resetWorker(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/** A report's "Calculated Parameters" rows, keyed by each column's label from its Data Format section. */
export function parseReport(report: string): Record<string, string>[] {
  const labels: string[] = [];
  for (const m of report.matchAll(/^Column\s+(\d+):\s*(.+?)\s*$/gm)) labels[Number(m[1]) - 1] = m[2];
  const start = report.indexOf("Calculated Parameters");
  if (start < 0 || !labels.length) return [];
  const rows: Record<string, string>[] = [];
  for (const line of report.slice(start).split(/\r?\n/).slice(1)) {
    if (/^\*+/.test(line.trim())) break;
    if (!line.includes(",")) continue;
    const cells = line.split(",").map((c) => c.trim());
    rows.push(Object.fromEntries(labels.map((l, i) => [l, cells[i] ?? ""])));
  }
  return rows;
}
