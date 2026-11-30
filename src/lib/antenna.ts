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
  /** True for a row that adds up other parts (a dipole's total), so trimming advice leaves it out. */
  sum?: boolean;
  note?: string;
}

export interface AntennaDesign {
  id: string;
  name: string;
  factorLabel: string;
  defaultFactor: number;
  elements: ElementSpec[];
  /** Typical feed-point impedance and how to match it. */
  feed: string;
  notes: string[];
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
    notes: ["Raising or lowering the ends into an inverted V lowers the impedance closer to 50 Ω."],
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
        note: "With a 90° angle at the top; where the end ropes tie off",
      },
    ],
    feed: "About 50 Ω with a 90–120° angle at the top. Feed with 50 Ω coax through a 1:1 choke or balun.",
    notes: [
      "A half-wave dipole hung from one support at the center, with the legs sloping down.",
      "Ends close to the ground lower the resonance, so it often trims a little shorter than a flat dipole.",
      "Radiates more evenly all round than a flat dipole, with less of a dip off the wire ends.",
      "Keep the ends out of reach: they carry high voltage when you transmit.",
    ],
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
    notes: [
      "The pattern splits into two main lobes broadside to the wire, with about 1.8 dB more gain than a half-wave dipole.",
      "Stretching each leg to 0.64 λ makes an extended double Zepp, with a little more gain and an easier feed impedance.",
    ],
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
    notes: [
      "Many builds use the coax shield as the counterpoise; a short wire like this one is a common starting point.",
      "A half-wave on one band is also resonant on its even harmonics, which is why EFHWs work multiband.",
    ],
  },
  {
    id: "sloper-terminated",
    name: "Sloping long wire, terminated",
    factorLabel: "Shortening factor",
    defaultFactor: 1,
    elements: [
      { name: "Wire", fraction: 1, scaled: false, note: "One wavelength or more; longer narrows the beam and adds gain" },
      { name: "Counterpoise at the radio", fraction: 0.25, scaled: false, note: "Laid on the ground under the low end" },
    ],
    feed: "About 400–600 Ω, nearly the same across a wide band. Feed through a tuner or a 9:1 unun to coax.",
    notes: [
      "The high end ties to a tree or mast through a resistor of about 600 Ω, with a wire from the resistor down to a ground stake.",
      "Use a non-inductive resistor rated for at least half your transmit power: much of the power ends up heating it.",
      "Signal goes mostly along the wire toward the high end. Point it at the station you want to reach.",
      "Slope it about 30–45°. Length isn't critical, so there's nothing to trim.",
    ],
  },
  {
    id: "sloper-tuner",
    name: "Sloping long wire, with tuner",
    factorLabel: "Shortening factor",
    defaultFactor: 1,
    elements: [
      { name: "Wire", fraction: 1, scaled: false, note: "One wavelength; the tuner takes up the difference" },
      { name: "Counterpoise at the radio", fraction: 0.25, scaled: false, note: "Laid on the ground under the low end" },
    ],
    feed: "High and changing with frequency at the fed end. Feed through a tuner at the wire, or a 9:1 unun to coax and a tuner.",
    notes: [
      "The high end ties to a tree or mast through an insulator; the low end comes down to the tuner by the radio.",
      "Radiates in four lobes at about 55° from the wire, two each way, not toward one end.",
      "Near whole multiples of a half wave the fed end is thousands of ohms, which many tuners can't match. If yours won't, add or take off about a tenth of the wire.",
      "Slope it about 30–45°. The counterpoise matters: without it the coax shield and the radio become part of the antenna.",
    ],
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
    notes: ["Radials are cut to a full quarter wave (246/f ft), about 5% longer than the radiator."],
  },
  {
    id: "jungle292",
    name: "Jungle 292",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Radiator", fraction: 0.25 },
      { name: "Radials", fraction: 0.25, count: 3, scaled: false },
    ],
    feed: "About 50 Ω with the radials drooped about 45°. Coax center to the radiator, shield to all three radials.",
    notes: [
      "A wire ground plane hung from a tree limb or pole: rope to an insulator at the top, the radiator down to the feed, and three radials sloping out and down.",
      "Space the radials evenly, about 120° apart, and tie each off with rope through an insulator.",
      "Hang it as high as you can, clear of brush. Run the coax away from the radials.",
    ],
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
    notes: ["Gives about 3 dB more gain toward the horizon than a quarter wave."],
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
    notes: ["Loops resonate slightly longer than a wavelength, hence a factor above 1."],
  },
  {
    id: "jpole",
    name: "J-pole",
    factorLabel: "Shortening factor",
    defaultFactor: 0.95,
    elements: [
      { name: "Long element", fraction: 0.75, note: "Half-wave radiator on top of the stub" },
      { name: "Short element (stub)", fraction: 0.25 },
      { name: "Feed tap from the bottom", fraction: 0.02, note: "Starting point; slide it for lowest SWR", position: true },
    ],
    feed: "Matched to 50 Ω by where the coax taps onto the stub.",
    notes: ["Keep the gap between the elements small, about 1–2 inches on 2 m and 70 cm."],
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
    notes: [
      "Pick the cable to fill in its velocity factor; the length is the electrical length inside the coax.",
      "Measure from the connector's reference plane, and check with an antenna analyzer if you have one.",
    ],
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
  note?: string;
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
    note: e.note,
    tuned: e.scaled !== false && !e.position,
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
