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

export type AntennaKind = "isotropic" | "dipole" | "inverted-v" | "whip";

export const ANTENNA_KINDS: { id: AntennaKind; name: string; heightLabel?: string }[] = [
  { id: "dipole", name: "Horizontal dipole", heightLabel: "Dipole height" },
  { id: "inverted-v", name: "Inverted V", heightLabel: "Apex height" },
  { id: "whip", name: "Vertical whip" },
  { id: "isotropic", name: "Isotropic (0 dBi)" },
];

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
export function gainDbi(kind: AntennaKind, elevDeg: number, mhz: number, heightM: number, g: Ground): number {
  if (kind === "isotropic") return 0;
  const elev = (Math.max(0.01, elevDeg) * Math.PI) / 180;
  let u: number;
  let total: number;
  if (kind === "whip") {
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

const fmt = (x: number) => Math.max(-99.99, x).toFixed(2).padStart(7);

/** A VOACAP Type 14 file for an antenna: 1 to 30 MHz, gain at 0° to 90° elevation. */
export function type14(kind: AntennaKind, heightM: number, g: Ground, name: string): string {
  const lines = [name.slice(0, 40), " 3     3 parameters", "  0.00  [ 1] Max Gain dBi..:", "  14    [ 2] Antenna Type..: 30 x (efficiency + 91 gain values) follow", "  1.0   [ 3] Frequency"];
  for (let f = 1; f <= 30; f++) {
    const gains = Array.from({ length: 91 }, (_, e) => gainDbi(kind, e, f, heightM, g));
    lines.push(`${String(f).padStart(3)}   0.00 ${gains.slice(0, 10).map(fmt).join(" ")}`);
    for (let j = 10; j < 90; j += 10) lines.push(`             ${gains.slice(j, j + 10).map(fmt).join(" ")}`);
    lines.push(`             ${fmt(gains[90])}`);
  }
  return `${lines.join("\n")}\n`;
}
