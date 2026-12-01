// A site's sheet: the radios it runs (one per net it's on), what they draw
// from its battery, how long the battery lasts, and the antenna it builds for
// each net, cut to the net's frequency.
//
// Draw is estimated only where the radio's own figures aren't entered, and the
// estimate leans high so runtime errs short:
// - Transmit: the RF power at 35% efficiency (typical radios do 40 to 60%).
// - Receive: a tenth of the RF power, and never under 1 W (it covers the
//   receiver, display and any data processing).
// Average draw weighs the two by the plan's talk ratio.

import { type AntennaDesign, type ElementLength, elementLengths, findDesign } from "./antenna";
import type { Plan, PlanNet } from "./plan";

/** Share of DC input that comes out as RF on transmit, for the estimate. */
export const TX_EFFICIENCY = 0.35;
/** Receive draw as a share of RF power, and its floor, W. */
export const RX_SHARE = 0.1;
export const RX_MIN_W = 1;

const num = (v: string) => {
  const x = Number.parseFloat(v);
  return Number.isFinite(x) ? x : undefined;
};

/** A radio's draw on transmit and on receive, W, and whether each is the estimate. */
export function radioDraw(net: PlanNet): { txW: number; rxW: number; txEstimated: boolean; rxEstimated: boolean } | undefined {
  const rf = num(net.power);
  const tx = num(net.txDraw);
  const rx = num(net.rxDraw);
  if (tx === undefined && !(rf && rf > 0)) return undefined;
  const txW = tx !== undefined && tx >= 0 ? tx : rf! / TX_EFFICIENCY;
  const rxW = rx !== undefined && rx >= 0 ? rx : Math.max(RX_MIN_W, (rf ?? 0) * RX_SHARE);
  return { txW, rxW, txEstimated: tx === undefined, rxEstimated: rx === undefined };
}

export interface SiteRadioSheet {
  net: PlanNet;
  /** Average draw at the talk ratio, W; undefined without power or draw figures. */
  avgW?: number;
  txW?: number;
  rxW?: number;
  estimated: boolean;
  /** The antenna this site builds for the net, cut to its frequency. */
  antenna?: { design: AntennaDesign; lengths: ElementLength[] };
}

export interface SiteSheet {
  radios: SiteRadioSheet[];
  /** All the radios' average draw together, W. */
  totalW: number;
  /** Radios with no power figure, left out of the total. */
  unknown: number;
  /** Usable battery energy, Wh; undefined without a battery. */
  usableWh?: number;
  /** Battery runtime, hours; undefined without a battery or any draw. */
  hours?: number;
}

/** The sheet for one site of a plan. */
export function siteSheet(plan: Plan, siteId: string): SiteSheet {
  const site = plan.sites.find((s) => s.id === siteId);
  const talk = Math.min(100, Math.max(0, num(plan.talk) ?? 10)) / 100;
  const usable = Math.min(100, Math.max(0, num(plan.usable) ?? 80)) / 100;
  const radios = plan.nets
    .filter((n) => n.members.includes(siteId))
    .map((net): SiteRadioSheet => {
      const draw = radioDraw(net);
      const design = findDesign(site?.antennas[net.id] ?? "");
      const freqHz = (num(net.freq) ?? 0) * 1e6;
      const antenna = design && freqHz > 0 ? { design, lengths: elementLengths(design, freqHz, design.defaultFactor) } : undefined;
      return draw
        ? { net, txW: draw.txW, rxW: draw.rxW, avgW: talk * draw.txW + (1 - talk) * draw.rxW, estimated: draw.txEstimated || draw.rxEstimated, antenna }
        : { net, estimated: false, antenna };
    });
  const totalW = radios.reduce((t, r) => t + (r.avgW ?? 0), 0);
  const ah = num(site?.batteryAh ?? "");
  const v = num(site?.batteryV ?? "");
  const usableWh = ah && ah > 0 && v && v > 0 ? ah * v * usable : undefined;
  return {
    radios,
    totalW,
    unknown: radios.filter((r) => r.avgW === undefined).length,
    usableWh,
    hours: usableWh !== undefined && totalW > 0 ? usableWh / totalW : undefined,
  };
}

/** Hours for people: minutes under one, whole hours from ten, one decimal between. */
export function hoursText(h: number): string {
  if (h < 1) return `${Math.max(1, Math.floor(h * 60))} min`;
  if (h < 10) return `${Math.floor(h * 10) / 10} h`;
  return h < 72 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} days`;
}
