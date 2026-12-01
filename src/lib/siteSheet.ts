// A site's sheet: the radios it runs (one per net it's on), what they draw,
// how long its BB-2590s last, the generator that would carry it, and the
// antenna it builds for each net, cut to the net's frequency and raised to
// that net's height.
//
// Draw is estimated only where the radio's own figures aren't entered, and the
// estimate leans high so runtime errs short:
// - Transmit: the RF power at 35% efficiency (typical radios do 40 to 60%).
// - Receive: a tenth of the RF power, and never under 1 W (it covers the
//   receiver, display and any data processing).
// Average draw weighs the two by each net's TX duty cycle (10% when blank).
//
// Battery: each BB-2590 in 12 V (parallel) mode is its amp-hour rating at
// 14.4 V nominal; makers rate them 216 to 298 Wh, and the default 15 Ah is the
// low end. Battery health (80% when blank) scales that to what they still hold.
//
// Generator: every radio keying at once, through power supplies at 85%, plus
// recharging the site's batteries in about 4 hours, kept under 80% of the
// generator's rating.

import { type AntennaDesign, type ElementLength, elementLengths, findDesign } from "./antenna";
import type { Plan, PlanNet } from "./plan";

/** Share of DC input that comes out as RF on transmit, for the estimate. */
export const TX_EFFICIENCY = 0.35;
/** Receive draw as a share of RF power, and its floor, W. */
export const RX_SHARE = 0.1;
export const RX_MIN_W = 1;
/** A BB-2590's nominal voltage in 12 V (parallel) mode. */
export const BB2590_V = 14.4;
/** Default BB-2590 rating in 12 V mode, Ah: the low end of what makers list. */
export const BB2590_AH = 15;
/** AC to DC power supply and charger efficiency. */
export const SUPPLY_EFFICIENCY = 0.85;
/** Hours to recharge a site's batteries, for the generator load. */
export const CHARGE_HOURS = 4;
/** Keep a generator's load at or under this share of its rating. */
export const GENERATOR_LIMIT = 0.8;
/** Common portable and trailer generator sizes, kW. */
export const GENERATOR_KW = [1, 2, 3, 5, 10, 15, 30, 60] as const;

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
  /** Average draw at the duty cycle, W; undefined without power or draw figures. */
  avgW?: number;
  txW?: number;
  rxW?: number;
  estimated: boolean;
  /** The antenna this site builds for the net, cut to its frequency. */
  antenna?: { design: AntennaDesign; lengths: ElementLength[] };
}

export interface GeneratorPick {
  kw: number;
  /** How many of that size; more than one only past the largest. */
  count: number;
  /** The load it carries, W. */
  loadW: number;
  /** Of which, recharging the batteries, W. */
  chargeW: number;
}

export interface SiteSheet {
  radios: SiteRadioSheet[];
  /** All the radios' average draw together, W. */
  totalW: number;
  /** All the radios transmitting at once, W DC. */
  peakW: number;
  /** Radios with no power figure, left out of the totals. */
  unknown: number;
  /** BB-2590s at the site. */
  batteries: number;
  /** Battery energy at the plan's health, Wh; undefined without batteries. */
  usableWh?: number;
  /** Battery runtime, hours; undefined without batteries or any draw. */
  hours?: number;
  generator?: GeneratorPick;
}

/** The smallest generator that keeps a load under the limit; past the largest, the fewest of those. */
export function pickGenerator(loadW: number, chargeW = 0): GeneratorPick | undefined {
  if (!(loadW > 0)) return undefined;
  for (const kw of GENERATOR_KW) if (loadW <= kw * 1000 * GENERATOR_LIMIT) return { kw, count: 1, loadW, chargeW };
  const kw = GENERATOR_KW[GENERATOR_KW.length - 1];
  return { kw, count: Math.ceil(loadW / (kw * 1000 * GENERATOR_LIMIT)), loadW, chargeW };
}

/** The sheet for one site of a plan. */
export function siteSheet(plan: Plan, siteId: string): SiteSheet {
  const site = plan.sites.find((s) => s.id === siteId);
  const pct = (v: string | undefined, blank: number) => Math.min(100, Math.max(0, num(v ?? "") ?? blank)) / 100;
  const health = pct(site?.health, 80);
  const ah = num(site?.batteryAh ?? "") ?? BB2590_AH;
  const radios = plan.nets
    .filter((n) => n.members.includes(siteId))
    .map((net): SiteRadioSheet => {
      const draw = radioDraw(net);
      const talk = pct(net.talk, 10);
      const design = findDesign(site?.antennas[net.id] ?? "");
      const freqHz = (num(net.freq) ?? 0) * 1e6;
      const antenna = design && freqHz > 0 ? { design, lengths: elementLengths(design, freqHz, design.defaultFactor) } : undefined;
      return draw
        ? { net, txW: draw.txW, rxW: draw.rxW, avgW: talk * draw.txW + (1 - talk) * draw.rxW, estimated: draw.txEstimated || draw.rxEstimated, antenna }
        : { net, estimated: false, antenna };
    });
  const totalW = radios.reduce((t, r) => t + (r.avgW ?? 0), 0);
  const peakW = radios.reduce((t, r) => t + (r.txW ?? 0), 0);
  const batteries = Math.max(0, Math.floor(num(site?.batteries ?? "") ?? 0));
  const usableWh = batteries > 0 && ah && ah > 0 ? batteries * ah * BB2590_V * health : undefined;
  const chargeW = batteries > 0 && ah && ah > 0 ? (batteries * ah * BB2590_V) / CHARGE_HOURS / SUPPLY_EFFICIENCY : 0;
  return {
    radios,
    totalW,
    peakW,
    unknown: radios.filter((r) => r.avgW === undefined).length,
    batteries,
    usableWh,
    hours: usableWh !== undefined && totalW > 0 ? usableWh / totalW : undefined,
    generator: peakW > 0 ? pickGenerator(peakW / SUPPLY_EFFICIENCY + chargeW, chargeW) : undefined,
  };
}

/** Hours for people: minutes under one, whole hours from ten, one decimal between. */
export function hoursText(h: number): string {
  if (h < 1) return `${Math.max(1, Math.floor(h * 60))} min`;
  if (h < 10) return `${Math.floor(h * 10) / 10} h`;
  return h < 72 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} days`;
}

/** A generator pick in words: "2 kW", or "3 × 60 kW". */
export const generatorText = (g: GeneratorPick) => (g.count > 1 ? `${g.count} × ${g.kw} kW` : `${g.kw} kW`);
