// Antenna element lengths. Each element is a fraction of the free-space
// wavelength, times a factor for how much shorter (or longer) a real
// conductor resonates:
//
//   length = fraction * (c / f) * factor
//
// The default factors reproduce the familiar ARRL rules of thumb:
//   0.95 gives 468/f ft for a half-wave dipole, 234/f ft for a quarter wave
//   1.02 gives 1005/f ft for a full-wave loop
// They depend on conductor thickness and surroundings, so cut a little long
// and trim to resonance.

import { wavelengthM } from "./fspl";

export interface ElementSpec {
  name: string;
  /** Fraction of a free-space wavelength. */
  fraction: number;
  /** How many of this element the antenna has. */
  count?: number;
  /** False for parts not scaled by the factor, like ground-plane radials. */
  scaled?: boolean;
  /** True for a position rather than a length to cut, like the J-pole's feed tap. */
  position?: boolean;
  /** True for a part cut to its length once and not trimmed, though it scales with the factor (a Jungle 292's spacing sticks). */
  exact?: boolean;
  /** True for a row that adds up other parts (a dipole's total), so trimming advice leaves it out. */
  sum?: boolean;
}

export interface AntennaDesign {
  id: string;
  name: string;
  factorLabel: string;
  defaultFactor: number;
  elements: ElementSpec[];
  /** Typical feed-point impedance and how to match it. */
  feed: string;
}

export const designs: AntennaDesign[] = [
  {
    id: "dipole",
    name: "Half-wave dipole",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Each leg", fraction: 0.25, count: 2 },
      { name: "Total length", fraction: 0.5, sum: true },
    ],
    feed: "About 50–75 Ω (73 Ω in free space). Feed with 50 Ω coax through a 1:1 choke or balun.",
  },
  {
    id: "invertedv",
    name: "Inverted V",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Each leg", fraction: 0.25, count: 2 },
      { name: "Total length", fraction: 0.5, sum: true },
      {
        name: "Span between the ends",
        fraction: 0.5 * Math.SQRT1_2,
        position: true,
      },
    ],
    feed: "About 50 Ω with a 90–120° angle at the top. Feed with 50 Ω coax through a 1:1 choke or balun.",
  },
  {
    id: "fullwave",
    name: "Full-wave dipole",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Each leg", fraction: 0.5, count: 2 },
      { name: "Total length", fraction: 1, sum: true },
    ],
    feed: "Several thousand ohms at the center, not 50 Ω. Feed with ladder line to a tuner, or a quarter-wave matching section.",
  },
  {
    id: "efhw",
    name: "End-fed half-wave",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Radiator", fraction: 0.5 },
      { name: "Counterpoise (typical)", fraction: 0.05, scaled: false },
    ],
    feed: "2,000–5,000 Ω at the end. Needs a 49:1 or 64:1 transformer (unun).",
  },
  {
    id: "sloper-terminated",
    name: "Sloping long wire, terminated",
    factorLabel: "Shortening factor",
    defaultFactor: 1,
    elements: [
      { name: "Wire", fraction: 1, scaled: false },
      { name: "Counterpoise at the radio", fraction: 0.25, scaled: false },
    ],
    feed: "About 400–600 Ω across a wide band; feed through a tuner or a 9:1 unun. The high end goes through a 600 Ω non-inductive resistor, rated for half your power, to a ground stake.",
  },
  {
    id: "sloper-tuner",
    name: "Sloping long wire, with tuner",
    factorLabel: "Shortening factor",
    defaultFactor: 1,
    elements: [
      { name: "Wire", fraction: 1, scaled: false },
      { name: "Counterpoise at the radio", fraction: 0.25, scaled: false },
    ],
    feed: "High and changing with frequency at the fed end. Feed through a tuner at the wire, or a 9:1 unun to coax and a tuner.",
  },
  {
    id: "groundplane",
    name: "Quarter-wave ground plane",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Radiator", fraction: 0.25 },
      { name: "Radials", fraction: 0.25, count: 4, scaled: false },
    ],
    feed: "About 36 Ω with flat radials, close to 50 Ω with radials drooped 30–45°.",
  },
  {
    id: "jungle292",
    name: "Jungle 292",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Legs", fraction: 0.25, count: 3 },
      { name: "Spacing sticks", fraction: 0.25, count: 3, exact: true },
    ],
    feed: "Coax center to all three legs at the top; the shield isn't connected at the antenna. The match depends on the height and the coax run, so check the SWR.",
  },
  {
    id: "fiveeighths",
    name: "5/8-wave vertical",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Radiator", fraction: 0.625 },
      { name: "Radials", fraction: 0.25, count: 4, scaled: false },
    ],
    feed: "Not 50 Ω on its own. Needs a base matching coil or network.",
  },
  {
    id: "loop",
    name: "Full-wave loop",
    factorLabel: "Lengthening factor",
    defaultFactor: 1.02,
    elements: [
      { name: "Total wire", fraction: 1 },
      { name: "Each side (square / quad)", fraction: 0.25, count: 4 },
      { name: "Each side (triangle / delta)", fraction: 1 / 3, count: 3 },
    ],
    feed: "About 100–120 Ω. Use a 2:1 balun, or a quarter-wave section of 75 Ω coax.",
  },
  {
    id: "jpole",
    name: "J-pole",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Long element", fraction: 0.75 },
      { name: "Short element (stub)", fraction: 0.25 },
      { name: "Feed tap from the bottom", fraction: 0.02, position: true },
    ],
    feed: "Matched to 50 Ω by where the coax taps onto the stub.",
  },
  {
    id: "coaxstub",
    name: "Coax quarter-wave stub",
    factorLabel: "Velocity factor",
    defaultFactor: 0.66,
    elements: [
      { name: "Quarter wave", fraction: 0.25 },
      { name: "Half wave", fraction: 0.5 },
    ],
    feed: "Cut coax for matching sections, phasing lines and band-stop stubs.",
  },
];

/** The antenna design with this id, or undefined when there's none. */
export function findDesign(id: string): AntennaDesign | undefined {
  return designs.find((d) => d.id === id);
}

export interface ElementLength {
  name: string;
  count: number;
  lengthM: number;
  /**
   * True for a part that sets the resonance, so it's cut long and trimmed to
   * tune. Radials, counterpoises and positions are cut to length once.
   */
  tuned: boolean;
  /** True for a row that adds up other parts, left out of trimming advice. */
  sum: boolean;
}

/** How much longer than its final length to cut a tuned part, so there's room to trim: 5%. */
export const CUT_ALLOWANCE = 0.05;

/** The length to cut a part: its final length plus the allowance when it's tuned, otherwise exact. */
export const cutLength = (e: ElementLength): number => (e.tuned ? e.lengthM * (1 + CUT_ALLOWANCE) : e.lengthM);

/**
 * How much to take off a tuned part (negative: how much to add) when the
 * antenna resonates at measuredHz instead of targetHz. Resonance moves inversely
 * with length, so a part now currentM long needs to become currentM times
 * measuredHz / targetHz.
 */
export function trimAmount(currentM: number, targetHz: number, measuredHz: number): number {
  return currentM * (1 - measuredHz / targetHz);
}

/**
 * The cut length of each element of a design at a frequency. Each element is a
 * fraction of the wavelength, times the velocity or end-effect factor unless
 * the element is marked as not scaled. Throws for a frequency or factor that
 * isn't above zero, which the page checks first.
 */
export function elementLengths(design: AntennaDesign, freqHz: number, factor: number): ElementLength[] {
  if (!(freqHz > 0)) throw new RangeError("Frequency must be above zero");
  if (!(factor > 0)) throw new RangeError("The factor must be above zero");
  const lambda = wavelengthM(freqHz);
  return design.elements.map((e) => ({
    name: e.name,
    count: e.count ?? 1,
    lengthM: e.fraction * lambda * (e.scaled === false ? 1 : factor),
    tuned: e.scaled !== false && !e.position && !e.exact,
    sum: !!e.sum,
  }));
}

export interface BandPreset {
  label: string;
  mhz: number;
}

/** Common frequencies for quick picks, mostly US amateur and personal radio. */
export const bandPresets: BandPreset[] = [
  { label: "80 m", mhz: 3.8 },
  { label: "40 m", mhz: 7.15 },
  { label: "20 m", mhz: 14.2 },
  { label: "10 m", mhz: 28.4 },
  { label: "6 m", mhz: 50.125 },
  { label: "2 m", mhz: 146.52 },
  { label: "MURS", mhz: 151.82 },
  { label: "1.25 m", mhz: 223.5 },
  { label: "70 cm", mhz: 446 },
  { label: "GMRS", mhz: 462.6 },
  { label: "915 MHz", mhz: 915 },
  { label: "2.4 GHz", mhz: 2440 },
];
