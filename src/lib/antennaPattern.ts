// Idealized radiation patterns for the Antenna Length designs, to show the
// shape each one radiates: thin straight wires with a sinusoidal current, in
// free space, or over a perfect ground for the verticals with radials. Real
// patterns change with height, ground, feed line and anything nearby, so these
// are shapes to plan with, not site predictions.
//

const deg = Math.PI / 180;

/** A thin center-fed wire of the given length (in wavelengths), against the angle from its axis. */
export function wireField(lengthWl: number, fromAxisDeg: number): number {
  const kl2 = Math.PI * lengthWl; // k·L/2
  const t = fromAxisDeg * deg;
  const s = Math.sin(t);
  if (Math.abs(s) < 1e-6) return 0;
  return Math.abs((Math.cos(kl2 * Math.cos(t)) - Math.cos(kl2)) / s);
}

type V3 = [number, number, number];

/**
 * A straight piece of wire from a to b (positions in wavelengths) carrying
 * current(u) at the point u of the way along (0 at a, 1 at b), as a complex
 * phasor [real, imaginary], flowing from a toward b.
 */
export interface WireSegment {
  a: V3;
  b: V3;
  current: (u: number) => [number, number];
}

/**
 * The far field of any set of straight wires, relative (not normalized), at an
 * angle from straight up (theta) and an azimuth (phi). Each wire is cut into
 * short pieces; each piece adds its current, phased by where it sits, and only
 * the part across the line of sight radiates.
 */
export function segmentsField(segs: WireSegment[], thetaDeg: number, phiDeg: number, steps = 32): number {
  const st = Math.sin(thetaDeg * deg);
  const r: V3 = [st * Math.cos(phiDeg * deg), st * Math.sin(phiDeg * deg), Math.cos(thetaDeg * deg)];
  const re: V3 = [0, 0, 0];
  const im: V3 = [0, 0, 0];
  for (const { a, b, current } of segs) {
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    if (!(len > 0)) continue;
    for (let i = 0; i < steps; i++) {
      const u = (i + 0.5) / steps;
      const phase = 2 * Math.PI * (r[0] * (a[0] + d[0] * u) + r[1] * (a[1] + d[1] * u) + r[2] * (a[2] + d[2] * u));
      const [ir, ii] = current(u);
      const cr = (ir * Math.cos(phase) - ii * Math.sin(phase)) / steps;
      const ci = (ir * Math.sin(phase) + ii * Math.cos(phase)) / steps;
      for (let k = 0; k < 3; k++) {
        re[k] += d[k] * cr;
        im[k] += d[k] * ci;
      }
    }
  }
  // Only the part of the current across the line of sight radiates that way.
  const across = (v: V3) => {
    const dot = v[0] * r[0] + v[1] * r[1] + v[2] * r[2];
    return (v[0] - dot * r[0]) ** 2 + (v[1] - dot * r[1]) ** 2 + (v[2] - dot * r[2]) ** 2;
  };
  return Math.sqrt(across(re) + across(im));
}

/** An inverted V: two quarter-wave legs from the apex, each sloping down 45° (a 90° angle at the top), along x. */
const INVERTED_V: WireSegment[] = (() => {
  const h = 0.25 * Math.SQRT1_2;
  return [
    { a: [-h, 0, -h], b: [0, 0, 0], current: (u) => [Math.sin((Math.PI / 2) * u), 0] },
    { a: [0, 0, 0], b: [h, 0, -h], current: (u) => [Math.sin((Math.PI / 2) * (1 - u)), 0] },
  ];
})();

/** A one-wavelength wire along x, fed at the −x end: open at the far end (a standing wave), or terminated (a wave running toward +x). */
const longWire = (terminated: boolean): WireSegment[] => [
  {
    a: [-0.5, 0, 0],
    b: [0.5, 0, 0],
    current: terminated ? (u) => [Math.cos(2 * Math.PI * u), -Math.sin(2 * Math.PI * u)] : (u) => [Math.sin(2 * Math.PI * (1 - u)), 0],
  },
];
const SLOPER_TERMINATED = longWire(true);
const SLOPER_TUNER = longWire(false);

/** Field strength as dB below the peak, floored at floorDb. */
export const toDb = (field: number, floorDb = -30): number => (field > 0 ? Math.max(floorDb, 20 * Math.log10(field)) : floorDb);

/**
 * The full 3D pattern: relative field (0–1, not normalized) at an angle from
 * straight up (theta, 0–180°) and an azimuth (phi, from the +x axis toward +y).
 * Wire antennas lie along x, as drawn; verticals stand along z; the loop
 * stands in the x–z plane, strongest along y. Undefined for the coax stub.
 */
export function pattern3d(designId: string): ((thetaDeg: number, phiDeg: number) => number) | undefined {
  // The angle from the x axis, for wires lying along x.
  const fromX = (t: number, p: number) => (Math.acos(Math.max(-1, Math.min(1, Math.sin(t * deg) * Math.cos(p * deg)))) / deg);
  switch (designId) {
    case "dipole":
    case "efhw":
      return (t, p) => wireField(0.5, fromX(t, p));
    case "fullwave":
      return (t, p) => wireField(1, fromX(t, p));
    case "invertedv":
      return (t, p) => segmentsField(INVERTED_V, t, p);
    case "sloper-terminated":
      return (t, p) => segmentsField(SLOPER_TERMINATED, t, p);
    case "sloper-tuner":
      return (t, p) => segmentsField(SLOPER_TUNER, t, p);
    case "jungle292":
      // Three legs hanging from the feed with the coax shield above: roughly a vertical half-wave, in free space.
      return (t) => wireField(0.5, t);
    case "groundplane":
    case "fiveeighths": {
      const h = designId === "fiveeighths" ? 0.625 : 0.25;
      // Over ground: nothing below the horizon.
      return (t) => (t > 90 ? 0 : wireField(2 * h, t));
    }
    case "jpole":
      return (t) => wireField(0.5, t);
    case "loop":
      // Two horizontal half-wave wires a quarter wave apart, one above the other.
      return (t, p) => wireField(0.5, fromX(t, p)) * Math.abs(Math.cos((Math.PI / 4) * Math.cos(t * deg)));
    default:
      return undefined;
  }
}
