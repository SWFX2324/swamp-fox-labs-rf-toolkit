// Terrain path loss in background workers. The terrain model is the slow part
// of Coverage, the relay finder and Mesh placement (about a second per site at
// Fine detail on a phone, longer on older ones); run on the page's thread it
// froze the screen. Here the radials are split into small tasks shared among
// a few workers, one per spare processor core, so the screen keeps responding
// and the work finishes sooner. Same answer as coveragePathLoss.

import { coveragePathLoss, type RadialSamples } from "../lib/coverage";
import type { ModelSettings } from "../lib/propagation";
import type { PathLossReply, PathLossTask } from "../lib/pathLossWorker";

/** Radials per task: small enough to share out evenly and to drop quickly when stopped. */
const RADIALS_PER_TASK = 6;

interface Job {
  aborted: boolean;
  /** Tasks not yet handed to a worker. */
  queue: PathLossTask[];
  /** Finished rows by task id. */
  done: Map<number, Float32Array[]>;
  total: number;
  resolve: () => void;
  reject: (e: Error) => void;
}

interface Slot {
  worker: Worker;
  job?: Job;
}

let slots: Slot[] | undefined;
let broken = false;
const jobs: Job[] = [];
let nextId = 1;

/** Takes a job off the list, if it's on it. */
const drop = (job: Job) => {
  const i = jobs.indexOf(job);
  if (i >= 0) jobs.splice(i, 1);
};

/** Workers to start: one per core, leaving one for the page, from 1 to 4. */
const workerCount = () => Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));

function pool(): Slot[] | undefined {
  if (broken || typeof Worker === "undefined") return undefined;
  if (!slots) {
    try {
      slots = Array.from({ length: workerCount() }, () => {
        const slot: Slot = { worker: new Worker(new URL("../lib/pathLossWorker.ts", import.meta.url), { type: "module" }) };
        slot.worker.onmessage = (e: MessageEvent<PathLossReply>) => {
          const job = slot.job;
          slot.job = undefined;
          if (job && !job.aborted) {
            if (e.data.ok) {
              job.done.set(e.data.id, e.data.loss);
              if (job.done.size === job.total) {
                drop(job);
                job.resolve();
              }
            } else {
              job.aborted = true;
              drop(job);
              job.reject(new Error(e.data.error));
            }
          }
          feed();
        };
        // A worker that can't load or crashes: every job still waiting falls back to the page's thread.
        slot.worker.onerror = (e) => {
          e.preventDefault();
          failAll();
        };
        return slot;
      });
    } catch {
      broken = true;
      return undefined;
    }
  }
  return slots;
}

/** Stops the pool for good and fails what's waiting, so callers fall back. */
function failAll(): void {
  broken = true;
  for (const s of slots ?? []) s.worker.terminate();
  slots = undefined;
  for (const job of jobs.splice(0)) if (!job.aborted) job.reject(new Error("workers unavailable"));
}

/** Hands the next waiting task to each free worker, oldest job first. */
function feed(): void {
  for (const slot of slots ?? []) {
    if (slot.job) continue;
    const job = jobs.find((j) => !j.aborted && j.queue.length);
    if (!job) return;
    const task = job.queue.shift()!;
    slot.job = job;
    slot.worker.postMessage(task, task.elevations.map((e) => e.buffer as ArrayBuffer));
  }
}

/**
 * coveragePathLoss in the background. With a signal, stopping it drops the
 * tasks not yet started and rejects with an AbortError. Falls back to the
 * page's thread where workers aren't available.
 */
export async function pathLossInBackground(
  s: RadialSamples,
  freqHz: number,
  txHeightM: number,
  rxHeightM: number | Float32Array[],
  model: ModelSettings,
  signal?: AbortSignal,
): Promise<Float32Array[]> {
  const p = pool();
  if (!p) return coveragePathLoss(s, freqHz, txHeightM, rxHeightM, model);
  const ids: number[] = [];
  const queue: PathLossTask[] = [];
  for (let r = 0; r < s.elevations.length; r += RADIALS_PER_TASK) {
    const end = Math.min(s.elevations.length, r + RADIALS_PER_TASK);
    const id = nextId++;
    ids.push(id);
    queue.push({
      id,
      // Copies: the page keeps its own heights, and the copies move to the worker without another copy.
      elevations: s.elevations.slice(r, end).map((e) => e.slice()),
      stepM: s.stepM,
      freqHz,
      txHeightM,
      rxHeightM: typeof rxHeightM === "number" ? rxHeightM : rxHeightM.slice(r, end),
      model: { ...model },
    });
  }
  const job = { aborted: false, queue, done: new Map(), total: queue.length } as Job;
  try {
    await new Promise<void>((resolve, reject) => {
      job.resolve = resolve;
      job.reject = reject;
      const stop = () => {
        job.aborted = true;
        drop(job);
        reject(new DOMException("Stopped", "AbortError"));
      };
      if (signal?.aborted) return stop();
      signal?.addEventListener("abort", stop, { once: true });
      jobs.push(job);
      feed();
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    // The workers failed: work it out here instead.
    return coveragePathLoss(s, freqHz, txHeightM, rxHeightM, model);
  }
  return ids.flatMap((id) => job.done.get(id)!);
}
