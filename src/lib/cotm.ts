// Comms on the move: a transmitter driving a route.
// - Link: at even steps along the route, the link from the vehicle to each
//   fixed station, worked out both ways over the terrain between them (the Mesh
//   link math, with each end's own radio). The weaker way rates each link, and
//   the best station rates the step.
// - Coverage: at the start, the end, each checkpoint and even steps between,
//   the area the vehicle covers, with the Coverage tool's radial math. Each
//   point is shaded for the weaker way between the vehicle and a station there.
//
// Like the rest of the app this leans cautious: no credit for antenna gain
// beyond what's entered, and clutter at both ends from the Settings environment.

import { type Environment, clutterLossDb, effectiveHeightM } from "./environment";
import type { LatLon } from "./geo";
import { distanceBetweenM } from "./geo";
import { type LinkQuality, linkQuality } from "./linkLines";
import { type EndRadio, meshLink } from "./mesh";
import type { ProfileStatus } from "./profile";
import { type ModelSettings, defaultModel } from "./propagation";
import { type RadialSamples, coveragePathLoss, marginsFromLoss, sampleRadials } from "./coverage";

export interface CotmRadios {
  freqHz: number;
  vehicle: EndRadio;
  station: EndRadio;
  vehicleHeightM: number;
  stationHeightM: number;
  fadeMarginDb: number;
  environment?: Environment;
  model?: ModelSettings;
  k?: number;
}

export interface RouteStep {
  /** Distance along the route, meters. */
  d: number;
  at: LatLon;
  marginDb: number;
  quality: LinkQuality;
  /** The station with the best margin here. */
  station: number;
  /** Margin to each station, dB, in station order. */
  margins: number[];
  profile?: ProfileStatus;
}

/** A distance along the route and how the link holds there. */
export interface RatedSpot {
  d: number;
  quality: LinkQuality;
}

/** Ground heights at evenly spaced points from a to b, a end first. */
export type ElevationsBetween = (a: LatLon, b: LatLon) => number[];

/** The link to each fixed station at each step along the route; the best one rates the step. */
export function routeLink(steps: { d: number; at: LatLon }[], stations: LatLon[], r: CotmRadios, elevations: ElevationsBetween): RouteStep[] {
  const shared = { freqHz: r.freqHz, ...r.vehicle, fadeMarginDb: r.fadeMarginDb, environment: r.environment, model: r.model, k: r.k };
  return steps.map(({ d, at }) => {
    const links = stations.map((site) => {
      const distanceM = Math.max(1, distanceBetweenM(at, site));
      return meshLink(shared, distanceM, r.vehicleHeightM, r.stationHeightM, distanceM >= 50 ? elevations(at, site) : undefined, 0, undefined, [r.vehicle, r.station]);
    });
    const margins = links.map((l) => l.marginDb);
    const best = margins.reduce((b, m, i) => (m > margins[b] ? i : b), 0);
    const marginDb = margins[best] ?? Number.NEGATIVE_INFINITY;
    return { d, at, marginDb, quality: linkQuality(marginDb, r.fadeMarginDb), station: best, margins, profile: links[best]?.profile };
  });
}

/** One station's link along the route, from steps worked out for all of them. */
export const stationSpots = (steps: RouteStep[], station: number, fadeMarginDb: number): RatedSpot[] =>
  steps.map((s) => ({ d: s.d, quality: linkQuality(s.margins[station], fadeMarginDb) }));

/** How much of the route is good, marginal and without a link, as shares of its length. */
export function routeShares(steps: RatedSpot[]): Record<LinkQuality, number> {
  const out: Record<LinkQuality, number> = { good: 0, marginal: 0, fail: 0 };
  const total = steps.length > 1 ? steps.at(-1)!.d - steps[0].d : 0;
  if (!(total > 0)) {
    if (steps[0]) out[steps[0].quality] = 1;
    return out;
  }
  // Each step stands for half the way to each neighbor.
  steps.forEach((s, i) => {
    const before = i > 0 ? (s.d - steps[i - 1].d) / 2 : 0;
    const after = i < steps.length - 1 ? (steps[i + 1].d - s.d) / 2 : 0;
    out[s.quality] += (before + after) / total;
  });
  return out;
}

/** Runs of the route with the same quality, for drawing it in colored pieces. */
export function routeRuns(steps: RatedSpot[]): { quality: LinkQuality; from: number; to: number }[] {
  const runs: { quality: LinkQuality; from: number; to: number }[] = [];
  steps.forEach((s, i) => {
    const last = runs.at(-1);
    if (last && last.quality === s.quality) last.to = i;
    else runs.push({ quality: s.quality, from: Math.max(0, i - (last ? 1 : 0)), to: i });
  });
  return runs;
}

export interface CoverageSpot {
  /** Distance along the route, meters. */
  d: number;
  samples: RadialSamples;
  /** Margin at every radial point, dB, for the weaker way. */
  margins: Float32Array[];
}

/**
 * The vehicle's coverage at one spot: radials out to radiusM, path loss over
 * the terrain, and the margin for the weaker way (the lower-powered end
 * transmitting; gains and cable count both ways the same).
 */
export function coverageAt(at: LatLon, d: number, radiusM: number, detail: { radials: number; steps: number }, sample: (p: LatLon) => number, r: CotmRadios): CoverageSpot {
  const samples = sampleRadials(at, radiusM, detail.radials, detail.steps, (q) => Math.max(0, sample(q)));
  const env = r.environment;
  const txH = env ? effectiveHeightM(env, r.vehicleHeightM) : r.vehicleHeightM;
  const rxH = env ? effectiveHeightM(env, r.stationHeightM) : r.stationHeightM;
  const loss = coveragePathLoss(samples, r.freqHz, txH, rxH, r.model ?? defaultModel);
  const clutter = env ? clutterLossDb(env, r.freqHz, r.vehicleHeightM) + clutterLossDb(env, r.freqHz, r.stationHeightM) : 0;
  const weakerTx = r.vehicle.txPowerDbm <= r.station.txPowerDbm ? r.vehicle : r.station;
  const rx = weakerTx === r.vehicle ? r.station : r.vehicle;
  const margins = marginsFromLoss(loss, {
    eirpDbm: weakerTx.txPowerDbm - weakerTx.cableLossDb + weakerTx.gainDbi,
    rxGainDbi: rx.gainDbi,
    rxCableLossDb: rx.cableLossDb,
    sensitivityDbm: Math.max(r.vehicle.sensitivityDbm, r.station.sensitivityDbm),
    clutterLossDb: clutter,
  });
  return { d, samples, margins };
}
