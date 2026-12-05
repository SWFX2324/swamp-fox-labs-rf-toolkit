// The HF Planner's link to the ITU engine: an ITURHFProp input file from the
// page's choices, and the engine's report read back into hours and frequencies.
//
// The engine is ITU-R P.533-14 with P.372 noise (the ITU's own code). Its main
// answer here is basic circuit reliability (BCR): the share of days in the
// month that the signal-to-noise ratio meets what the mode needs, in that
// hour, on that frequency. It also gives the operational MUF (the highest
// frequency the path supports on a median day) and the median SNR.

import type { LatLon } from "../geo";

export type NoiseEnvironment = "QUIETRURAL" | "RURAL" | "RESIDENTIAL" | "CITY";

export const NOISE_ENVIRONMENTS: { id: NoiseEnvironment; name: string }[] = [
  { id: "QUIETRURAL", name: "Quiet rural" },
  { id: "RURAL", name: "Rural" },
  { id: "RESIDENTIAL", name: "Residential" },
  { id: "CITY", name: "City" },
];

/** What the link carries: the bandwidth and the signal-to-noise ratio it needs. */
export interface HfMode {
  id: string;
  name: string;
  bandwidthHz: number;
  snrDb: number;
}

export const HF_MODES: HfMode[] = [
  // Voice a trained operator can copy through some noise; clear voice needs more.
  { id: "ssb", name: "SSB voice", bandwidthHz: 3000, snrDb: 15 },
  { id: "ssb-weak", name: "SSB voice, operator copy", bandwidthHz: 3000, snrDb: 10 },
  { id: "ssb-clear", name: "SSB voice, clear", bandwidthHz: 3000, snrDb: 25 },
  { id: "data", name: "Data, 3 kHz", bandwidthHz: 3000, snrDb: 10 },
  { id: "cw", name: "CW", bandwidthHz: 500, snrDb: 0 },
];

export interface HfInputs {
  tx: LatLon;
  rx: LatLon;
  year: number;
  /** 1 to 12. */
  month: number;
  /** 12-month smoothed sunspot number (R12), 1 to 311. */
  ssn: number;
  powerW: number;
  freqsMHz: number[];
  mode: HfMode;
  noise: NoiseEnvironment;
  /** Antenna gain offsets, dBi, on top of the patterns. */
  txGainDbi: number;
  rxGainDbi: number;
  /** Antenna pattern files (VOACAP Type 14) in the engine's file system; isotropic when absent. */
  txAntFile?: string;
  rxAntFile?: string;
  /** Percent of days the SNR figure at reliability is quoted for. */
  reliabilityPct: number;
}

const f = (n: number, digits = 6) => Number(n.toFixed(digits)).toString();

/** The ITURHFProp input file for a plan: all 24 hours (UTC), each frequency. */
export function buildInput(i: HfInputs): string {
  const point = (p: LatLon) => [f(p.lat), f(p.lon)];
  const [rxLat, rxLon] = point(i.rx);
  const powerDbkW = 10 * Math.log10(Math.max(1e-6, i.powerW) / 1000);
  return [
    'PathName "RF Toolkit HF Planner"',
    'PathTXName "TX"',
    `Path.L_tx.lat ${point(i.tx)[0]}`,
    `Path.L_tx.lng ${point(i.tx)[1]}`,
    `TXAntFilePath "${i.txAntFile ?? "ISOTROPIC"}"`,
    `TXGOS ${f(i.txGainDbi, 2)}`,
    'PathRXName "RX"',
    `Path.L_rx.lat ${rxLat}`,
    `Path.L_rx.lng ${rxLon}`,
    `RXAntFilePath "${i.rxAntFile ?? "ISOTROPIC"}"`,
    `RXGOS ${f(i.rxGainDbi, 2)}`,
    'AntennaOrientation "TX2RX"',
    `Path.year ${i.year}`,
    `Path.month ${i.month}`,
    // ITURHFProp numbers hours 1 to 24; hour 24 is 00 UTC.
    `Path.hour ${Array.from({ length: 24 }, (_, h) => h + 1).join(",")}`,
    `Path.SSN ${Math.round(Math.min(311, Math.max(1, i.ssn)))}`,
    `Path.frequency ${i.freqsMHz.map((x) => f(x, 4)).join(",")}`,
    `Path.txpower ${f(powerDbkW, 3)}`,
    `Path.BW ${f(i.mode.bandwidthHz, 1)}`,
    `Path.SNRr ${f(i.mode.snrDb, 1)}`,
    `Path.SNRXXp ${Math.round(Math.min(99, Math.max(1, i.reliabilityPct)))}`,
    `Path.ManMadeNoise "${i.noise}"`,
    'Path.Modulation "ANALOG"',
    'Path.SorL "SHORTPATH"',
    'RptFileFormat "RPT_D | RPT_BMUFD | RPT_OPMUF | RPT_OPMUFD | RPT_PR | RPT_NOISETOTAL | RPT_NOISETOTALD | RPT_SNR | RPT_SNRXX | RPT_BCR"',
    ...["LL", "LR", "UL", "UR"].flatMap((c) => [`${c}.lat ${rxLat}`, `${c}.lng ${rxLon}`]),
    "latinc 1.0",
    "lnginc 1.0",
    "",
  ].join("\n");
}

export interface HfCell {
  freqMHz: number;
  /** Basic circuit reliability, percent of days. */
  bcr: number;
  /** Median SNR, dB. */
  snr: number;
  /** SNR met on the reliability share of days, dB. */
  snrAtReliability: number;
  /** Median received power, dBW. */
  prDbw: number;
  /** Total noise, dB above kT0b (P.372), and its upper decile, dB. */
  noiseDb: number;
  noiseUpperDb: number;
}

export interface HfHour {
  /** 0 to 23, UTC. */
  utcHour: number;
  /** Operational MUF on a median day, MHz. */
  opMuf: number;
  /** Operational MUF met on 90% of days (the FOT), MHz. */
  opMuf90: number;
  /** Basic MUF on a median day, MHz. */
  muf50: number;
  cells: HfCell[];
}

export interface HfResult {
  distanceKm: number;
  hours: HfHour[];
}

/** Reads the engine's report into 24 hours, each with every frequency in order. */
export function readResult(rows: Record<string, string>[], freqsMHz: number[]): HfResult {
  const col = (r: Record<string, string>, start: string) => {
    const key = Object.keys(r).find((k) => k.startsWith(start));
    return key ? Number(r[key]) : Number.NaN;
  };
  const hours: HfHour[] = Array.from({ length: 24 }, (_, h) => ({ utcHour: h, opMuf: Number.NaN, opMuf90: Number.NaN, muf50: Number.NaN, cells: [] }));
  let distanceKm = Number.NaN;
  for (const r of rows) {
    const hour = col(r, "Hour") % 24;
    const freq = col(r, "Frequency");
    const h = hours[hour];
    if (!h || !Number.isFinite(freq)) continue;
    distanceKm = col(r, "D -");
    h.opMuf = col(r, "OPMUF -");
    h.opMuf90 = col(r, "OPMUF90");
    h.muf50 = col(r, "MUF50");
    h.cells.push({ freqMHz: freq, bcr: col(r, "BCR"), snr: col(r, "SNR -"), snrAtReliability: col(r, "SNRXXp"), prDbw: col(r, "Pr -"), noiseDb: col(r, "FamT"), noiseUpperDb: col(r, "DuT") });
  }
  // Keep the frequencies in the order asked for.
  for (const h of hours) h.cells.sort((a, b) => freqsMHz.findIndex((x) => Math.abs(x - a.freqMHz) < 1e-6) - freqsMHz.findIndex((x) => Math.abs(x - b.freqMHz) < 1e-6));
  return { distanceKm, hours };
}

/** An input that has the engine dump each hour's path, for the midpoint's critical frequencies. */
export function buildDumpInput(i: HfInputs): string {
  return buildInput({ ...i, freqsMHz: [Math.min(...i.freqsMHz)] }).replace(/^RptFileFormat .*$/m, 'RptFileFormat "RPT_DUMPPATH"');
}

/** The F2 and E layer critical frequencies at the path's midpoint, by UTC hour, from the engine's path dump. */
export function readMidpoint(dump: string): { foF2: number; foE: number }[] {
  const out = Array.from({ length: 24 }, () => ({ foF2: Number.NaN, foE: Number.NaN }));
  for (const part of dump.split(/^\s*Hour\s+=\s+/m).slice(1)) {
    const hour = Number.parseInt(part, 10) % 24;
    const mid = part.indexOf("MidPath");
    if (!Number.isFinite(hour) || mid < 0) continue;
    const block = part.slice(mid, mid + 800);
    out[hour] = { foF2: Number(/foF2\s*=\s*([\d.]+)/.exec(block)?.[1]), foE: Number(/foE\s*=\s*([\d.]+)/.exec(block)?.[1]) };
  }
  return out;
}

/** P.533's thermal reference: kT0 per hertz, dBW. */
const KT0_DBW = -204;

/** SNR for a received power, a noise level (dB above kT0b) and a bandwidth, as P.533 works it out. */
export const snrDb = (prDbw: number, noiseDb: number, bandwidthHz: number) => prDbw - noiseDb - 10 * Math.log10(bandwidthHz) - KT0_DBW;

export type HfQuality = "excellent" | "good" | "marginal" | "none" | "error";

/** How a reliability (% of days) reads: excellent from 90, good from 75, marginal from 50, no link below; error when there's no answer. */
export const hfQuality = (bcr: number): HfQuality => (!Number.isFinite(bcr) ? "error" : bcr >= 90 ? "excellent" : bcr >= 75 ? "good" : bcr >= 50 ? "marginal" : "none");

/** Each rating in words. */
export const HF_QUALITY_NAMES: Record<HfQuality, string> = { excellent: "Excellent", good: "Good", marginal: "Marginal", none: "No link", error: "Error" };

/** The 12-month smoothed sunspot number to start from: the planner asks the user to check the current value. */
export const DEFAULT_SSN = 100;
