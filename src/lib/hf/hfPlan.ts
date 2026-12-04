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
  /** Antenna gain over isotropic, dBi, both ends; the engine's antennas are isotropic plus this offset. */
  txGainDbi: number;
  rxGainDbi: number;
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
    'TXAntFilePath "ISOTROPIC"',
    `TXGOS ${f(i.txGainDbi, 2)}`,
    'PathRXName "RX"',
    `Path.L_rx.lat ${rxLat}`,
    `Path.L_rx.lng ${rxLon}`,
    'RXAntFilePath "ISOTROPIC"',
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
    'RptFileFormat "RPT_D | RPT_OPMUF | RPT_SNR | RPT_SNRXX | RPT_BCR"',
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
}

export interface HfHour {
  /** 0 to 23, UTC. */
  utcHour: number;
  /** Operational MUF on a median day, MHz. */
  opMuf: number;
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
  const hours: HfHour[] = Array.from({ length: 24 }, (_, h) => ({ utcHour: h, opMuf: Number.NaN, cells: [] }));
  let distanceKm = Number.NaN;
  for (const r of rows) {
    const hour = col(r, "Hour") % 24;
    const freq = col(r, "Frequency");
    const h = hours[hour];
    if (!h || !Number.isFinite(freq)) continue;
    distanceKm = col(r, "D -");
    h.opMuf = col(r, "OPMUF");
    h.cells.push({ freqMHz: freq, bcr: col(r, "BCR"), snr: col(r, "SNR -"), snrAtReliability: col(r, "SNRXXp") });
  }
  // Keep the frequencies in the order asked for.
  for (const h of hours) h.cells.sort((a, b) => freqsMHz.findIndex((x) => Math.abs(x - a.freqMHz) < 1e-6) - freqsMHz.findIndex((x) => Math.abs(x - b.freqMHz) < 1e-6));
  return { distanceKm, hours };
}

export type HfQuality = "good" | "marginal" | "poor";

/** How a reliability reads: good on 90% of days or more, marginal from 50%, poor below. */
export const hfQuality = (bcr: number): HfQuality => (bcr >= 90 ? "good" : bcr >= 50 ? "marginal" : "poor");

/** The 12-month smoothed sunspot number to start from: the planner asks the user to check the current value. */
export const DEFAULT_SSN = 100;
