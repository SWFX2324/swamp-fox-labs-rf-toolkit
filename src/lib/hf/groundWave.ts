// Ground wave for the HF Planner: NTIA's LFMF model (C++, compiled to
// WebAssembly; tools/hf/build-lfmf.sh), checked against NTIA's own test cases.
// It gives the basic transmission loss along a smooth earth for 0.01 to 30 MHz
// and antennas under 50 m, for either polarization.

import createLfmf from "./engine/lfmf.mjs";
import wasmUrl from "./engine/lfmf.wasm?url";

let lfmf: Promise<(...args: number[]) => number> | undefined;

/** Surface refractivity for a standard atmosphere, N-units. */
export const SURFACE_REFRACTIVITY = 301;

export interface GroundWaveInput {
  hTxM: number;
  hRxM: number;
  mhz: number;
  km: number;
  er: number;
  sigma: number;
  vertical: boolean;
}

/** Basic transmission loss along the ground, dB; NaN when the model can't work it out. */
export async function groundWaveLoss(i: GroundWaveInput): Promise<number> {
  lfmf ??= createLfmf({ locateFile: (p: string) => (p.endsWith(".wasm") ? wasmUrl : p) }).then((m) => m.cwrap("lfmf_loss", "number", ["number", "number", "number", "number", "number", "number", "number", "number", "number"]));
  const loss = await lfmf;
  const h = (m: number) => Math.min(50, Math.max(0, m));
  // Power doesn't change the basic loss; LFMF needs one anyway.
  return loss(h(i.hTxM), h(i.hRxM), i.mhz, 100, SURFACE_REFRACTIVITY, Math.max(0.001, i.km), i.er, i.sigma, i.vertical ? 1 : 0);
}
