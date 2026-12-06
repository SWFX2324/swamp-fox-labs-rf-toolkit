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
  /** Line of sight to each station, in station order. */
  profiles: (ProfileStatus | undefined)[];
  profile?: ProfileStatus;
}

/** A distance along the route and how the link holds there. */
export interface RatedSpot {
  d: number;
  quality: LinkQuality;
}

/** Ground heights at evenly spaced points from a to b, a end first. */
export type ElevationsBetween = (a: LatLon, b: LatLon) => number[];

/** A fixed station: where it is, and its own radio and antenna height when it doesn't use the shared ones. */
export interface CotmStation extends LatLon {
  radio?: EndRadio;
  heightM?: number;
}

/** The link to each fixed station at each step along the route; the best one rates the step. */
export function routeLink(steps: { d: number; at: LatLon }[], stations: CotmStation[], r: CotmRadios, elevations: ElevationsBetween): RouteStep[] {
  const shared = { freqHz: r.freqHz, ...r.vehicle, fadeMarginDb: r.fadeMarginDb, environment: r.environment, model: r.model, k: r.k };
  return steps.map(({ d, at }) => {
    const links = stations.map((site) => {
      const distanceM = Math.max(1, distanceBetweenM(at, site));
      return meshLink(shared, distanceM, r.vehicleHeightM, site.heightM ?? r.stationHeightM, distanceM >= 50 ? elevations(at, site) : undefined, 0, undefined, [r.vehicle, site.radio ?? r.station]);
    });
    const margins = links.map((l) => l.marginDb);
    const best = margins.reduce((b, m, i) => (m > margins[b] ? i : b), 0);
    const marginDb = margins[best] ?? Number.NEGATIVE_INFINITY;
    const profiles = links.map((l) => l.profile);
    return { d, at, marginDb, quality: linkQuality(marginDb, r.fadeMarginDb), station: best, margins, profiles, profile: profiles[best] };
  });
}

/** One station's link along the route, from steps worked out for all of them. */
export const stationSpots = (steps: RouteStep[], station: number, fadeMarginDb: number): RatedSpot[] =>
  steps.map((s) => ({ d: s.d, quality: linkQuality(s.margins[station], fadeMarginDb) }));

/** The stations that hear the vehicle at a step (good or marginal), in station order. */
export const hearingStations = (step: RouteStep, fadeMarginDb: number): number[] =>
  step.margins.flatMap((m, i) => (linkQuality(m, fadeMarginDb) === "fail" ? [] : [i]));

/** A stretch of the route and which stations hear the vehicle along it. */
export interface HearingRun {
  /** First and last step, by index. */
  from: number;
  to: number;
  /** Where it starts and ends along the route, meters (halfway to the next stretch). */
  fromD: number;
  toD: number;
  /** Stations that hear it the whole way. */
  stations: number[];
  /** Stations that hear it for only part of the way. */
  patchy: number[];
}

/**
 * The route cut into stretches by which stations hear the vehicle. Stretches
 * shorter than minM fold into the shorter neighbor, so a blip doesn't make its
 * own row; a station that drops out anywhere in a stretch counts as patchy
 * there, never as hearing it the whole way.
 */
export function hearingRuns(steps: RouteStep[], fadeMarginDb: number, minM = 0): HearingRun[] {
  if (!steps.length) return [];
  const heard = steps.map((s) => hearingStations(s, fadeMarginDb));
  // Stretches of identical steps, as [from, to] index pairs.
  let spans: [number, number][] = [];
  heard.forEach((h, i) => {
    const last = spans.at(-1);
    if (last && heard[last[0]].join() === h.join()) last[1] = i;
    else spans.push([i, i]);
  });
  const cutBefore = (i: number) => (i > 0 ? (steps[i - 1].d + steps[i].d) / 2 : steps[0].d);
  const cutAfter = (i: number) => (i < steps.length - 1 ? (steps[i].d + steps[i + 1].d) / 2 : steps[i].d);
  const lengthOf = ([a, b]: [number, number]) => cutAfter(b) - cutBefore(a);
  // Fold the shortest too-short stretch into its shorter neighbor until none are left.
  while (spans.length > 1) {
    let k = -1;
    spans.forEach((sp, i) => {
      if (lengthOf(sp) < minM && (k < 0 || lengthOf(sp) < lengthOf(spans[k]))) k = i;
    });
    if (k < 0) break;
    const left = k > 0 ? k - 1 : -1;
    const right = k < spans.length - 1 ? k + 1 : -1;
    const into = left < 0 ? right : right < 0 ? left : lengthOf(spans[left]) <= lengthOf(spans[right]) ? left : right;
    const merged: [number, number] = [Math.min(spans[k][0], spans[into][0]), Math.max(spans[k][1], spans[into][1])];
    spans = spans.flatMap((sp, i) => (i === Math.min(k, into) ? [merged] : i === Math.max(k, into) ? [] : [sp]));
  }
  const runs = spans.map(([from, to]): HearingRun => {
    const count = new Map<number, number>();
    for (let i = from; i <= to; i++) for (const st of heard[i]) count.set(st, (count.get(st) ?? 0) + 1);
    const all = [...count.keys()].sort((a, b) => a - b);
    const n = to - from + 1;
    return { from, to, fromD: cutBefore(from), toD: cutAfter(to), stations: all.filter((st) => count.get(st) === n), patchy: all.filter((st) => count.get(st)! < n) };
  });
  // Neighbors that came out the same after folding become one.
  return runs.reduce<HearingRun[]>((out, r) => {
    const last = out.at(-1);
    if (last && last.stations.join() === r.stations.join() && last.patchy.join() === r.patchy.join()) {
      last.to = r.to;
      last.toD = r.toD;
    } else out.push(r);
    return out;
  }, []);
}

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
  const spot = spotSamples(at, radiusM, detail, sample, r);
  return spotMargins(d, spot.samples, coveragePathLoss(spot.samples, r.freqHz, spot.txHeightM, spot.rxHeightM, spot.model), r);
}

/** coverageAt's first half: the radials and the heights and model their path loss needs. */
export function spotSamples(at: LatLon, radiusM: number, detail: { radials: number; steps: number }, sample: (p: LatLon) => number, r: CotmRadios) {
  const samples = sampleRadials(at, radiusM, detail.radials, detail.steps, (q) => Math.max(0, sample(q)));
  const env = r.environment;
  const txHeightM = env ? effectiveHeightM(env, r.vehicleHeightM) : r.vehicleHeightM;
  const rxHeightM = env ? effectiveHeightM(env, r.stationHeightM) : r.stationHeightM;
  return { samples, txHeightM, rxHeightM, model: r.model ?? defaultModel };
}

/** coverageAt's second half: margins for the weaker way from the path loss. */
export function spotMargins(d: number, samples: RadialSamples, loss: Float32Array[], r: CotmRadios): CoverageSpot {
  const env = r.environment;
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
