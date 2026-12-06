// Runs the quick node placement search: loads terrain around every node, works
// out the margin a new node would have to each one at every spot in the area,
// and scores each spot toward the chosen goal (see lib/nodePlacement.ts). The
// Mesh page then checks the best spots on detailed terrain profiles.

import { pathLossInBackground } from "./pathLossPool";
import { type CoverageRadio, coveragePatternLoss, marginAt, marginsFromLoss, sampleRadials } from "../lib/coverage";
import { type LatLon, bearingDeg, distanceBetweenM } from "../lib/geo";
import type { Beam } from "../lib/pattern";
import type { ModelSettings } from "../lib/propagation";
import { type PlacementContext, type PlacementGoal, cellCenter, meshMetrics, placementBox, placementScore } from "../lib/nodePlacement";
import { type Box, radiusToCover } from "../lib/relay";
import { ElevationGrid, chooseZoom, tilesCovering } from "../lib/terrainTiles";
import { loadTiles } from "./tileElevation";

export type HopRadio = Omit<CoverageRadio, "freqHz">;

export interface FinderNode extends LatLon {
  label: string;
  /** Antenna height for the terrain paths (above any clutter), meters. */
  pathHeightM: number;
  /** The node's antenna pattern, when it isn't a plain omni. */
  beam?: Beam;
  /** This node to the new node, and back; the weaker counts. */
  radios: [HopRadio, HopRadio];
}

export interface NodeFinderInputs {
  nodes: FinderNode[];
  freqHz: number;
  model: ModelSettings;
  /** The new node's antenna height for the terrain paths, meters. */
  newPathHeightM: number;
  goal: PlacementGoal;
  ctx: PlacementContext;
}

export interface NodeSurface {
  box: Box;
  width: number;
  height: number;
  /** The shading figure per cell, dB; NaN where a new node wouldn't help. */
  values: Float32Array;
  /** The ranking key per cell; NaN where a new node wouldn't help. */
  keys: Float32Array;
}

const RADIALS = 120;
const STEPS = 100;
const SURFACE_SIZE = 140;

/**
 * Scores every spot in the area for one more node. Undefined when canceled.
 * onStatus reports progress.
 */
export async function findNodeSpots(inputs: NodeFinderInputs, onStatus: (text: string) => void, signal: AbortSignal): Promise<NodeSurface | undefined> {
  const box = placementBox(inputs.nodes);
  // Each node's margin to a new node at every radial point around it. The
  // path loss runs in the background while the next node's terrain loads.
  const pending: Promise<{ samples: ReturnType<typeof sampleRadials>; margins: Float32Array[] }>[] = [];
  for (const node of inputs.nodes) {
    const r = radiusToCover(node, box);
    const z = chooseZoom(node, r, 36);
    const grid = new ElevationGrid(z);
    await loadTiles(tilesCovering(node, r, z), grid, { signal, onProgress: (done, total) => onStatus(`Loading terrain around ${node.label}: ${done} of ${total}…`) });
    if (signal.aborted) return undefined;
    // Sea-floor depths become sea level: the signal crosses the water surface.
    const samples = sampleRadials(node, r, RADIALS, STEPS, (q) => Math.max(0, grid.sample(q)));
    pending.push(
      pathLossInBackground(samples, inputs.freqHz, node.pathHeightM, inputs.newPathHeightM, inputs.model, signal).then((loss) => {
        // A directional antenna at the node loses gain off its aim, both ways.
        const pattern = node.beam ? coveragePatternLoss(samples, node.beam, node.pathHeightM, inputs.newPathHeightM) : undefined;
        const ways = node.radios.map((radio) => marginsFromLoss(loss, radio, pattern));
        return { samples, margins: ways[0].map((row, i) => row.map((v, k) => Math.min(v, ways[1][i][k]))) };
      }),
    );
  }
  onStatus("Working out each node's reach…");
  let grids: { samples: ReturnType<typeof sampleRadials>; margins: Float32Array[] }[];
  try {
    grids = await Promise.all(pending);
  } catch (err) {
    if (signal.aborted) return undefined;
    throw err;
  }
  if (signal.aborted) return undefined;

  onStatus("Scoring every spot…");
  await new Promise((resolve) => setTimeout(resolve, 30));
  const base = meshMetrics(inputs.ctx);
  const cells = SURFACE_SIZE * SURFACE_SIZE;
  const values = new Float32Array(cells).fill(Number.NaN);
  const keys = new Float32Array(cells).fill(Number.NaN);
  const extra = new Float64Array(inputs.nodes.length);
  for (let c = 0; c < cells; c++) {
    if (c % 2000 === 0) {
      if (signal.aborted) return undefined;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const p = cellCenter(box, SURFACE_SIZE, SURFACE_SIZE, c);
    for (let i = 0; i < grids.length; i++) {
      const g = grids[i];
      extra[i] = marginAt(g.samples, g.margins, bearingDeg(g.samples.site, p), distanceBetweenM(g.samples.site, p));
    }
    const s = placementScore(inputs.goal, inputs.ctx, base, extra);
    if (s) {
      values[c] = s.shadeDb;
      keys[c] = s.key;
    }
  }
  return { box, width: SURFACE_SIZE, height: SURFACE_SIZE, values, keys };
}
