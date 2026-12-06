/// <reference lib="webworker" />
// One background worker of the path-loss pool (calculators/pathLossPool.ts):
// works out terrain path loss for a few radials at a time, off the page's
// thread, so the screen keeps responding while coverage is calculated.

import { coveragePathLoss, type RadialSamples } from "./coverage";
import type { ModelSettings } from "./propagation";

export interface PathLossTask {
  id: number;
  elevations: Float32Array[];
  stepM: number;
  freqHz: number;
  txHeightM: number;
  rxHeightM: number | Float32Array[];
  model: ModelSettings;
}

export type PathLossReply = { id: number; ok: true; loss: Float32Array[] } | { id: number; ok: false; error: string };

self.onmessage = (e: MessageEvent<PathLossTask>) => {
  const t = e.data;
  let reply: PathLossReply;
  try {
    // Only the heights and the step are read; the rest of the samples doesn't matter here.
    const s = { elevations: t.elevations, stepM: t.stepM } as RadialSamples;
    const loss = coveragePathLoss(s, t.freqHz, t.txHeightM, t.rxHeightM, t.model);
    reply = { id: t.id, ok: true, loss };
    self.postMessage(reply, loss.map((l) => l.buffer as ArrayBuffer));
  } catch (err) {
    reply = { id: t.id, ok: false, error: (err as Error).message || String(err) };
    self.postMessage(reply);
  }
};
