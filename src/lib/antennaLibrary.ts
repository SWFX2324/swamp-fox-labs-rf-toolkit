// The antenna library: common field antennas with horizontal and vertical
// patterns, offered beside the simple shapes and any imported pattern files.
// All are taken as mounted for vertical polarization, the app's default.
//
// - Wire antennas (whip, dipole, collinear, discone) are omni: their vertical
//   cut is worked out from the current on thin straight wires (antennaPattern.ts),
//   so a collinear's flatter, narrower beam comes from the physics.
// - Beam antennas (Yagis, log-periodic, patch) use typical published
//   beamwidths and front-to-back ratios for each kind, in the parabolic main
//   lobe of 3GPP TR 36.814 (the same shape the app's sectors use). A real
//   antenna's datasheet pattern, imported as a file, beats these.
//
// Gains are typical and lean low (whips especially), in line with the app's
// conservative defaults. Each id is short and plain, so plans and share links
// carry it unchanged; an older copy of the app falls back to a simple shape.

import { wireField } from "./antennaPattern";

export interface LibraryAntenna {
  id: string;
  name: string;
  /** Peak gain to plan with, dBi. */
  gainDbi: number;
  /** The simple shape an older app uses instead: omni or directional. */
  shape: "omni" | "directional";
  /** Horizontal cut, dB below peak, clockwise from boresight, 360 values. */
  h: number[];
  /** Vertical cut, dB below peak, downward from the horizon, 360 values. */
  v: number[];
}

/** Nulls deeper than this mean nothing for planning; the cuts stop here. */
const FLOOR_DB = 40;
const deg = Math.PI / 180;
const cut = (f: (angleDeg: number) => number) => Array.from({ length: 360 }, (_, a) => Math.min(FLOOR_DB, Math.max(0, f(a))));

/** Elevation for a vertical-cut angle (0 at the horizon, 90 the ground, 270 the sky), −90 to 90 degrees. */
const elevationOf = (a: number) => -Math.asin(Math.sin(a * deg)) / deg;

/** A vertical omni from its field strength against the angle from the antenna's axis. */
function omni(field: (fromAxisDeg: number) => number): { h: number[]; v: number[] } {
  const peak = field(90);
  const loss = (fromAxis: number) => {
    const f = field(fromAxis) / peak;
    return f > 0 ? -20 * Math.log10(f) : FLOOR_DB;
  };
  return { h: cut(() => 0), v: cut((a) => loss(90 - elevationOf(a))) };
}

/** A beam antenna: parabolic main lobe in each plane, down to its front-to-back ratio. */
function directional(hBeamwidthDeg: number, vBeamwidthDeg: number, frontToBackDb: number): { h: number[]; v: number[] } {
  const off = (a: number) => Math.min(a, 360 - a);
  return {
    h: cut((a) => Math.min(12 * (off(a) / hBeamwidthDeg) ** 2, frontToBackDb)),
    v: cut((a) => Math.min(12 * (off(a) / vBeamwidthDeg) ** 2, frontToBackDb)),
  };
}

/** A half-wave dipole's field. */
const dipole = (fromAxisDeg: number) => wireField(0.5, fromAxisDeg);

/** Collinear: half-wave elements stacked in phase, spacing in wavelengths. */
function collinear(elements: number, spacingWl: number) {
  return (fromAxisDeg: number) => {
    const psi = 2 * Math.PI * spacingWl * Math.cos(fromAxisDeg * deg);
    let re = 0;
    let im = 0;
    for (let n = 0; n < elements; n++) {
      re += Math.cos(n * psi);
      im += Math.sin(n * psi);
    }
    return dipole(fromAxisDeg) * Math.hypot(re, im);
  };
}

export const libraryAntennas: LibraryAntenna[] = [
  // A whip on a handheld or vehicle radio rarely reaches a dipole's gain: a
  // small or poor ground plane, the body and the mount all take some. −3 dBi
  // matches the Settings default for whips.
  { id: "whip", name: "Whip", gainDbi: -3, shape: "omni", ...omni(dipole) },
  { id: "dipole", name: "Dipole", gainDbi: 2, shape: "omni", ...omni(dipole) },
  // Three stacked half-waves: about 6 dBi in a flatter beam.
  { id: "collinear", name: "Collinear", gainDbi: 6, shape: "omni", ...omni(collinear(3, 0.75)) },
  // Wideband, so it gives up a little gain against a dipole.
  { id: "discone", name: "Discone", gainDbi: 0, shape: "omni", ...omni(dipole) },
  { id: "yagi3", name: "Yagi, 3 elements", gainDbi: 7, shape: "directional", ...directional(104, 64, 15) },
  { id: "yagi5", name: "Yagi, 5 elements", gainDbi: 9.5, shape: "directional", ...directional(66, 52, 18) },
  { id: "yagi7", name: "Yagi, 7 elements", gainDbi: 11, shape: "directional", ...directional(52, 44, 20) },
  { id: "lpda", name: "Log-periodic", gainDbi: 6.5, shape: "directional", ...directional(115, 65, 18) },
  { id: "patch", name: "Patch", gainDbi: 8, shape: "directional", ...directional(70, 70, 20) },
];

/** The library antenna with this id, if it is one. */
export function libraryAntenna(id: string | undefined): LibraryAntenna | undefined {
  return id ? libraryAntennas.find((a) => a.id === id) : undefined;
}

/**
 * Directivity of a vertical omni from its field, dBi: the peak against the
 * average over the whole sphere. Used by the tests to check the gains above
 * against the physics.
 */
export function omniDirectivityDbi(field: (fromAxisDeg: number) => number): number {
  const steps = 1800;
  const peak = field(90) ** 2;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const t = ((i + 0.5) / steps) * 180;
    sum += (field(t) ** 2 / peak) * Math.sin(t * deg) * (Math.PI / steps);
  }
  return 10 * Math.log10(2 / sum);
}

/** The fields behind the omni entries, for the tests. */
export const omniFields = { dipole, collinear: collinear(3, 0.75) };
