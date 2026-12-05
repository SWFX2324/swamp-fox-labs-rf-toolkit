// Antenna gain patterns for the HF engine, as VOACAP "Type 14" files: for each
// frequency from 1 to 30 MHz, the gain in dBi at every elevation from 0° to
// 90°, toward the far station.
//
// Each antenna is a thin wire over real ground, worked out the standard way:
// the wire's own free-space pattern, plus its image in the ground weighted by
// the Fresnel reflection coefficients for that ground (horizontal and vertical
// polarization separately). Gain is the power density relative to the same
// wire radiating in free space, so energy lost into the ground counts against
// it. This leaves out the change in feed-point resistance near the ground; it
// was checked against the ITU's NEC-computed 14 MHz dipole at 10 m
// (ITURHFProp's dipole_14mhz_10m_aagl.13) within the tolerance in the tests.

export type AntennaKind = "isotropic" | "dipole" | "inverted-v" | "efhw" | "long-wire" | "square-loop" | "nvis-loop" | "whip";

/** The antennas a station can pick; heightLabel when it takes a height, length when it takes a wire length. */
export const ANTENNA_KINDS: { id: AntennaKind; name: string; heightLabel?: string; length?: boolean }[] = [
  { id: "dipole", name: "Horizontal dipole", heightLabel: "Dipole height" },
  { id: "inverted-v", name: "Inverted V", heightLabel: "Apex height" },
  { id: "efhw", name: "End-fed half wave (sloping)", heightLabel: "High end height" },
  { id: "long-wire", name: "Sloping long wire", heightLabel: "Far end height", length: true },
  { id: "square-loop", name: "Square loop (horizontal)", heightLabel: "Loop height" },
  { id: "nvis-loop", name: "NVIS loop (vehicle)" },
  { id: "whip", name: "Vertical whip" },
  { id: "isotropic", name: "Isotropic (0 dBi)" },
];

/** A long wire's length when none is entered, meters (about 80 ft). */
export const DEFAULT_LONG_WIRE_M = 25;
/** How high a sloping wire's low end sits, meters: the EFHW's far end, the long wire's tuner end. */
const LOW_END_M = 1.5;

export interface Ground {
  /** Relative permittivity. */
  er: number;
  /** Conductivity, S/m. */
  sigma: number;
}

/** Ground types from ITU-R P.527, the ones an HF site is likely to sit on. */
export const GROUNDS: { id: string; name: string; ground: Ground }[] = [
  { id: "sea", name: "Sea water", ground: { er: 70, sigma: 5 } },
  { id: "wet", name: "Wet ground", ground: { er: 30, sigma: 0.01 } },
  { id: "average", name: "Average ground", ground: { er: 15, sigma: 0.005 } },
  { id: "dry", name: "Dry ground", ground: { er: 7, sigma: 0.001 } },
  { id: "very-dry", name: "Very dry ground", ground: { er: 3, sigma: 0.0001 } },
];

interface Complex {
  re: number;
  im: number;
}
const c = (re: number, im = 0): Complex => ({ re, im });
const add = (a: Complex, b: Complex) => c(a.re + b.re, a.im + b.im);
const sub = (a: Complex, b: Complex) => c(a.re - b.re, a.im - b.im);
const mul = (a: Complex, b: Complex) => c(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a: Complex, b: Complex) => {
  const d = b.re * b.re + b.im * b.im;
  return c((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const csqrt = (a: Complex): Complex => {
  const r = Math.hypot(a.re, a.im);
  const re = Math.sqrt((r + a.re) / 2);
  const im = Math.sign(a.im || 1) * Math.sqrt(Math.max(0, (r - a.re) / 2));
  return c(re, im);
};
const abs2 = (a: Complex) => a.re * a.re + a.im * a.im;
const expj = (phase: number) => c(Math.cos(phase), Math.sin(phase));

/** Fresnel reflection coefficients at an elevation angle (radians): horizontal and vertical polarization. */
export function reflection(elev: number, mhz: number, g: Ground): { h: Complex; v: Complex } {
  const lambda = 299.792458 / mhz;
  const eps = c(g.er, -60 * lambda * g.sigma);
  const s = Math.sin(elev);
  const root = csqrt(sub(eps, c(Math.cos(elev) ** 2)));
  return {
    h: div(sub(c(s), root), add(c(s), root)),
    v: div(sub(mul(eps, c(s)), root), add(mul(eps, c(s)), root)),
  };
}

/** A half-wave dipole's field shape at angle psi (radians) from its axis. */
const halfWave = (psi: number) => {
  const sn = Math.sin(psi);
  return Math.abs(sn) < 1e-9 ? 0 : Math.cos((Math.PI / 2) * Math.cos(psi)) / sn;
};

/**
 * Relative power density toward (elevation, azimuth from the wire's axis),
 * for a horizontal half-wave wire at height h wavelengths, droop in radians
 * (0 for a flat dipole; an inverted V's legs slope down by this angle).
 */
function horizontalPower(elev: number, az: number, hWl: number, droop: number, mhz: number, g: Ground): number {
  const R = reflection(elev, mhz, g);
  const phase = 4 * Math.PI * hWl * Math.sin(elev);
  const img = expj(-phase);
  // Unit vectors: toward the observer, and the horizontal and vertical-plane field directions.
  const r = [Math.cos(elev) * Math.cos(az), Math.cos(elev) * Math.sin(az), Math.sin(elev)];
  const hv = [-Math.sin(az), Math.cos(az), 0];
  const vv = [-Math.sin(elev) * Math.cos(az), -Math.sin(elev) * Math.sin(az), Math.cos(elev)];
  let eh = c(0);
  let ev = c(0);
  // An inverted V as its two legs, each sloping down from the apex; a flat dipole has no droop.
  for (const side of [1, -1]) {
    const axis = [side * Math.cos(droop), 0, -Math.sin(droop)];
    const cosPsi = axis[0] * r[0] + axis[1] * r[1] + axis[2] * r[2];
    const psi = Math.acos(Math.max(-1, Math.min(1, cosPsi)));
    // Half the dipole's pattern from each leg, along that leg's direction.
    const f = halfWave(psi) / 2;
    const ah = (axis[0] * hv[0] + axis[1] * hv[1] + axis[2] * hv[2]) * side;
    const av = (axis[0] * vv[0] + axis[1] * vv[1] + axis[2] * vv[2]) * side;
    const sp = Math.sin(psi) || 1;
    eh = add(eh, c((f * ah) / sp));
    ev = add(ev, c((f * av) / sp));
  }
  // Direct wave plus the image: horizontal current images reverse, so 1 + Rh·e for the
  // horizontal part and 1 − Rv·e for the vertical part (both 1 − e over perfect ground).
  const th = mul(eh, add(c(1), mul(R.h, img)));
  const tv = mul(ev, sub(c(1), mul(R.v, img)));
  return abs2(th) + abs2(tv);
}

/** Relative power density for a short vertical whip at ground level, at an elevation. */
function whipPower(elev: number, mhz: number, g: Ground): number {
  const R = reflection(elev, mhz, g);
  // A short vertical monopole's pattern is cos(elev); its image adds with the vertical coefficient.
  return abs2(mul(c(Math.cos(elev)), add(c(1), R.v)));
}

// ---- Any wire shape ----
// A wire as short straight pieces, each with its share of a standing-wave current
// (the usual sinusoidal current for a thin wire). The far field adds up the pieces,
// direct and reflected; the gain divides by the same wire's power in free space.

type Vec = [number, number, number];
interface Piece {
  /** Middle of the piece, meters. */
  p: Vec;
  /** Direction along the wire. */
  u: Vec;
  /** Current times length. */
  w: number;
}
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A wire through the points given (meters), cut into pieces, with current(s, length) along it (s from the first point). */
function wire(points: Vec[], mhz: number, current: (s: number, length: number, k: number) => number, perWl = 24): Piece[] {
  const k = (2 * Math.PI * mhz) / 299.792458;
  const legs = points.slice(1).map((b, i) => {
    const a = points[i];
    const d: Vec = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    return { a, d, len: Math.hypot(...d) };
  });
  const total = legs.reduce((t, l) => t + l.len, 0);
  const pieces: Piece[] = [];
  let s0 = 0;
  for (const { a, d, len } of legs) {
    const n = Math.max(4, Math.ceil((len * mhz * perWl) / 299.792458));
    const u: Vec = [d[0] / len, d[1] / len, d[2] / len];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      pieces.push({ p: [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t], u, w: current(s0 + len * t, total, k) * (len / n) });
    }
    s0 += len;
  }
  return pieces;
}

/** The field toward unit vector r from the pieces (each mirrored when image is set), split into horizontal and vertical-plane parts. */
function field(pieces: Piece[], r: Vec, hv: Vec, vv: Vec, k: number, image: boolean): { h: Complex; v: Complex } {
  let h = c(0);
  let v = c(0);
  for (const pc of pieces) {
    const p: Vec = image ? [pc.p[0], pc.p[1], -pc.p[2]] : pc.p;
    // The image's current runs mirrored: horizontal parts reverse, vertical parts don't.
    const u: Vec = image ? [-pc.u[0], -pc.u[1], pc.u[2]] : pc.u;
    const e = expj(k * dot(r, p));
    h = add(h, mul(e, c(pc.w * dot(u, hv))));
    v = add(v, mul(e, c(pc.w * dot(u, vv))));
  }
  return { h, v };
}

/** Directions toward (elevation, azimuth), with the horizontal and vertical-plane field directions. */
const frame = (elev: number, az: number): [Vec, Vec, Vec] => [
  [Math.cos(elev) * Math.cos(az), Math.cos(elev) * Math.sin(az), Math.sin(elev)],
  [-Math.sin(az), Math.cos(az), 0],
  [-Math.sin(elev) * Math.cos(az), -Math.sin(elev) * Math.sin(az), Math.cos(elev)],
];

/** Power toward (elevation, azimuth) over the ground, direct plus reflected. */
function wirePower(pieces: Piece[], elev: number, az: number, mhz: number, g: Ground): number {
  const k = (2 * Math.PI * mhz) / 299.792458;
  const [r, hv, vv] = frame(elev, az);
  const R = reflection(elev, mhz, g);
  const d = field(pieces, r, hv, vv, k, false);
  const m = field(pieces, r, hv, vv, k, true);
  // The mirror image as over perfect ground, scaled by how much real ground reflects:
  // −Rh for the horizontal part (−1 over perfect ground), Rv for the vertical part (+1).
  const th = sub(d.h, mul(R.h, m.h));
  const tv = add(d.v, mul(R.v, m.v));
  return abs2(th) + abs2(tv);
}

/** The pieces' total power in free space, over the whole sphere. */
function freeSpacePower(pieces: Piece[], mhz: number): number {
  const k = (2 * Math.PI * mhz) / 299.792458;
  const nE = 36;
  const nA = 72;
  let total = 0;
  for (let i = 0; i < nE; i++) {
    const elev = -Math.PI / 2 + ((i + 0.5) / nE) * Math.PI;
    const band = Math.cos(elev) * (Math.PI / nE) * ((2 * Math.PI) / nA);
    for (let j = 0; j < nA; j++) {
      const [r, hv, vv] = frame(elev, ((j + 0.5) / nA) * 2 * Math.PI);
      const f = field(pieces, r, hv, vv, k, false);
      total += (abs2(f.h) + abs2(f.v)) * band;
    }
  }
  return total;
}

/**
 * The wire antennas as pieces, at a frequency, broadside to the path (the path runs along y;
 * wires run along x). Like the dipole, a resonant antenna is taken as cut for the frequency in
 * use; the long wire keeps its length and a tuner matches it.
 */
function wireAntenna(kind: AntennaKind, mhz: number, heightM: number, lengthM: number): Piece[] {
  const wl = 299.792458 / mhz;
  // A sloping wire from (0, 0, z0) for length len, rising or falling to z1.
  const slope = (z0: number, z1: number, len: number): Vec[] => {
    const rise = Math.max(-len, Math.min(len, z1 - z0));
    return [[0, 0, z0], [Math.sqrt(len * len - rise * rise), 0, z0 + rise]];
  };
  if (kind === "efhw") {
    // Half a wavelength from the high end down toward the low end; current zero at both ends.
    const len = wl / 2;
    return wire(slope(heightM, Math.min(heightM, LOW_END_M), len), mhz, (s, L) => Math.sin((Math.PI * s) / L));
  }
  if (kind === "long-wire") {
    // Fed at the tuner near the ground, rising to the far end; current zero at the far end.
    return wire(slope(Math.min(heightM, LOW_END_M), heightM, lengthM), mhz, (s, L, k) => Math.sin(k * (L - s)));
  }
  // Square loop: a wavelength around, flat at the height, fed in the middle of the side across the path.
  const a = wl / 4;
  const h = heightM;
  const pts: Vec[] = [[0, -a / 2, h], [a / 2, -a / 2, h], [a / 2, a / 2, h], [-a / 2, a / 2, h], [-a / 2, -a / 2, h], [0, -a / 2, h]];
  return wire(pts, mhz, (s, _L, k) => Math.cos(k * s));
}

/**
 * The vehicle NVIS loop: a small tuned loop about 1.5 m across on a vehicle. Small loops are
 * lossy, so this follows a published installed gain for this class of antenna (−24 dBi at 2 MHz,
 * −15 at 3.5, −8 at 10, −3 at 30; the low end of what's quoted), with a near-hemispherical
 * pattern that falls off toward the horizon.
 */
const NVIS_LOOP_GAIN: [number, number][] = [[2, -24], [3.5, -15], [10, -8], [30, -3]];
export function nvisLoopPeakDbi(mhz: number): number {
  const pts = NVIS_LOOP_GAIN;
  const f = Math.max(pts[0][0], Math.min(pts[pts.length - 1][0], mhz));
  let i = 0;
  while (i < pts.length - 2 && f > pts[i + 1][0]) i++;
  const [f0, g0] = pts[i];
  const [f1, g1] = pts[i + 1];
  const t = Math.log(f / f0) / Math.log(f1 / f0);
  return g0 + t * (g1 - g0);
}
const nvisLoopDbi = (elevDeg: number, mhz: number) => nvisLoopPeakDbi(mhz) - 10 * (1 - Math.sin((Math.max(0, elevDeg) * Math.PI) / 180)) ** 3;

/** A free-space half-wave dipole's total power, for gain relative to isotropic. */
const DIPOLE_POWER = (() => {
  let total = 0;
  const n = 360;
  for (let i = 0; i < n; i++) {
    const psi = ((i + 0.5) / n) * Math.PI;
    total += halfWave(psi) ** 2 * Math.sin(psi) * (Math.PI / n) * 2 * Math.PI;
  }
  return total;
})();
/** A free-space short dipole's total power: cos² over the sphere = 8π/3. */
const SHORT_POWER = (8 * Math.PI) / 3;

/** Gain toward an elevation (degrees) on the path, dBi. Wires are broadside to the path. */
export function gainDbi(kind: AntennaKind, elevDeg: number, mhz: number, heightM: number, g: Ground, lengthM = DEFAULT_LONG_WIRE_M): number {
  if (kind === "isotropic") return 0;
  if (kind === "nvis-loop") return nvisLoopDbi(elevDeg, mhz);
  const elev = (Math.max(0.01, elevDeg) * Math.PI) / 180;
  let u: number;
  let total: number;
  if (kind === "efhw" || kind === "long-wire" || kind === "square-loop") {
    const pieces = wireAntenna(kind, mhz, heightM, lengthM);
    u = wirePower(pieces, elev, Math.PI / 2, mhz, g);
    total = freeSpacePower(pieces, mhz);
  } else if (kind === "whip") {
    u = whipPower(elev, mhz, g);
    total = SHORT_POWER;
  } else {
    const hWl = (heightM * mhz) / 299.792458;
    u = horizontalPower(elev, Math.PI / 2, hWl, kind === "inverted-v" ? (30 * Math.PI) / 180 : 0, mhz, g);
    total = DIPOLE_POWER;
  }
  const gain = (4 * Math.PI * u) / total;
  return gain > 1e-10 ? 10 * Math.log10(gain) : -99.99;
}

/** Gain at every elevation from 0° to 90°, dBi, at one frequency. */
export function gainsAt(kind: AntennaKind, mhz: number, heightM: number, g: Ground, lengthM = DEFAULT_LONG_WIRE_M): number[] {
  if (kind === "efhw" || kind === "long-wire" || kind === "square-loop") {
    const pieces = wireAntenna(kind, mhz, heightM, lengthM);
    const total = freeSpacePower(pieces, mhz);
    return Array.from({ length: 91 }, (_, e) => {
      const gain = (4 * Math.PI * wirePower(pieces, (Math.max(0.01, e) * Math.PI) / 180, Math.PI / 2, mhz, g)) / total;
      return gain > 1e-10 ? 10 * Math.log10(gain) : -99.99;
    });
  }
  return Array.from({ length: 91 }, (_, e) => gainDbi(kind, e, mhz, heightM, g, lengthM));
}

const fmt = (x: number) => Math.max(-99.99, x).toFixed(2).padStart(7);

/** A VOACAP Type 14 file for an antenna: 1 to 30 MHz, gain at 0° to 90° elevation. */
export function type14(kind: AntennaKind, heightM: number, g: Ground, name: string, lengthM = DEFAULT_LONG_WIRE_M): string {
  const lines = [name.slice(0, 40), " 3     3 parameters", "  0.00  [ 1] Max Gain dBi..:", "  14    [ 2] Antenna Type..: 30 x (efficiency + 91 gain values) follow", "  1.0   [ 3] Frequency"];
  for (let f = 1; f <= 30; f++) {
    // The wire models work out the free-space total once per frequency.
    const gains = gainsAt(kind, f, heightM, g, lengthM);
    lines.push(`${String(f).padStart(3)}   0.00 ${gains.slice(0, 10).map(fmt).join(" ")}`);
    for (let j = 10; j < 90; j += 10) lines.push(`             ${gains.slice(j, j + 10).map(fmt).join(" ")}`);
    lines.push(`             ${fmt(gains[90])}`);
  }
  return `${lines.join("\n")}\n`;
}
