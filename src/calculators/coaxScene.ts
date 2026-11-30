// The Coax picture, in the same night-sky style as the Satellite Link scene: the
// radio on the left, the cable along the ground and up the mast, and the
// antenna on the right. The cable fades as it loses power, colored by how much
// gets there, and when the antenna isn't matched a second flow runs back along
// it for the reflected power. Two layouts: wide, and a taller one for phones.

import { stars } from "./satScene";

export interface CoaxSceneInput {
  wide: boolean;
  powerIn: string;
  powerOut: string;
  /** Share of the power that reaches the antenna, 0 to 1. */
  delivered: number;
  /** "Good", "Fair" or "Poor", and its status class (s-good, s-fair, s-fail). */
  rating: string;
  ratingCls: string;
  lossDb: number;
  /** The run, like "100 ft RG-213". */
  run: string;
  swr: number;
}

/** A number to the given decimal places, with a true minus sign for negatives. */
const fmt = (v: number, digits = 2) =>
  `${v < 0 ? "−" : ""}${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

/** The radio: a box with a lit display, two knobs and a carry handle, its bottom-left corner at x, ground. */
function radio(x: number, ground: number, s: number): string {
  return `
  <g class="cs-radio" transform="translate(${x} ${ground}) scale(${s})">
    <ellipse class="ss-shadow" cx="44" cy="0" rx="52" ry="5"/>
    <path class="cs-handle" d="M10 -46 V-56 H78 V-46"/>
    <rect class="cs-body" x="0" y="-46" width="88" height="44" rx="5"/>
    <rect class="cs-screen" x="8" y="-38" width="44" height="16" rx="2"/>
    <path class="cs-screen-line" d="M12 -30 H34 M12 -26 H46"/>
    <circle class="cs-knob" cx="64" cy="-30" r="7"/>
    <circle class="cs-knob small" cx="80" cy="-16" r="4"/>
    <rect class="cs-keys" x="8" y="-16" width="44" height="8" rx="2"/>
    <rect class="cs-port" x="86" y="-14" width="8" height="7" rx="1"/>
  </g>`;
}

/** A mast with a vertical antenna and four drooping radials; returns the art and the mast's feed point. */
function antenna(x: number, ground: number, s: number): { art: string; top: number } {
  const mastTop = ground - 96 * s;
  const art = `
  <g class="cs-ant">
    <ellipse class="ss-shadow" cx="${x}" cy="${ground}" rx="${22 * s}" ry="${4 * s}"/>
    <line class="cs-mast" x1="${x}" y1="${ground}" x2="${x}" y2="${mastTop}"/>
    <path class="cs-guy" d="M${x} ${mastTop + 30 * s} L${x - 34 * s} ${ground} M${x} ${mastTop + 30 * s} L${x + 34 * s} ${ground}"/>
    <rect class="cs-feed" x="${x - 5 * s}" y="${mastTop - 7 * s}" width="${10 * s}" height="${8 * s}" rx="${1.5 * s}"/>
    <line class="cs-whip" x1="${x}" y1="${mastTop - 7 * s}" x2="${x}" y2="${mastTop - 66 * s}"/>
    <circle class="ss-tip" cx="${x}" cy="${mastTop - 67 * s}" r="${2.2 * s}"/>
    <path class="cs-radial" d="M${x} ${mastTop - 2 * s} L${x - 40 * s} ${mastTop + 18 * s} M${x} ${mastTop - 2 * s} L${x + 40 * s} ${mastTop + 18 * s} M${x} ${mastTop - 2 * s} L${x - 18 * s} ${mastTop + 24 * s} M${x} ${mastTop - 2 * s} L${x + 18 * s} ${mastTop + 24 * s}"/>
  </g>`;
  return { art, top: mastTop };
}

/** Corner brackets just inside a frame w by h. */
const brackets = (w: number, h: number) => {
  const b = 18;
  const m = 8;
  return `<path class="ss-bracket" d="M${m} ${m + b} V${m} H${m + b} M${w - m - b} ${m} H${w - m} V${m + b} M${w - m} ${h - m - b} V${h - m} H${w - m - b} M${m + b} ${h - m} H${m} V${h - m - b}"/>`;
};

/** The coax picture as SVG, and its width to height ratio. */
export function coaxScene(i: CoaxSceneInput): { svg: string; ratio: string } {
  const w = i.wide ? 800 : 400;
  const h = i.wide ? 210 : 240;
  const ground = h - 34;
  const s = i.wide ? 1.05 : 0.8;
  const rx = i.wide ? 56 : 24;
  const ax = i.wide ? 716 : 352;
  const big = i.wide ? 24 : 20;
  const small = 11;
  const sa = i.wide ? 0.9 : 0.7;
  const { art: antArt, top } = antenna(ax, ground, sa);
  // The antenna side readout sits left of the mast, clear of the whip.
  const outX = ax - 50 * sa;

  // The cable: out of the radio's port, down to the ground, along it, and up the mast to the feed.
  const portX = rx + 94 * s;
  const portY = ground - 10.5 * s;
  const run = ground - 2;
  const upX = ax - 5 * sa;
  const cable = `M${portX.toFixed(1)} ${portY.toFixed(1)} Q${(portX + 16).toFixed(1)} ${portY.toFixed(1)} ${(portX + 18).toFixed(1)} ${run} L${(upX - 10).toFixed(1)} ${run} Q${upX.toFixed(1)} ${run} ${upX.toFixed(1)} ${(run - 10).toFixed(1)} L${upX.toFixed(1)} ${(top - 3 * sa).toFixed(1)}`;
  const status = i.ratingCls.replace("s-", "");
  const fade = Math.max(0.15, i.delivered).toFixed(2);
  // Reflected power runs back along the ground, just above the cable.
  const reflectedShare = i.swr > 1 ? ((i.swr - 1) / (i.swr + 1)) ** 2 : 0;
  const reflect =
    reflectedShare >= 0.005
      ? `<path class="cs-reflect" d="M${(upX - 14).toFixed(1)} ${run - 7} L${(portX + 22).toFixed(1)} ${run - 7}"/>`
      : "";

  const mid = (portX + upX) / 2;
  const reflectText = reflectedShare >= 0.005 ? ` · ${Math.round(reflectedShare * 100) || "<1"}% REFLECTED` : "";
  const svg = `
  <svg class="ss cs" viewBox="0 0 ${w} ${h}" role="img" aria-label="${i.powerIn} in, ${fmt(i.lossDb)} dB lost, ${i.powerOut} at the antenna, ${i.rating}">
    <defs>
      <linearGradient id="csSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#070d18"/>
        <stop offset="0.7" stop-color="#14263d"/>
        <stop offset="1" stop-color="#2a4560"/>
      </linearGradient>
      <linearGradient id="csFade" gradientUnits="userSpaceOnUse" x1="${portX.toFixed(1)}" y1="0" x2="${upX.toFixed(1)}" y2="0">
        <stop offset="0" class="cs-stop ${status}" stop-opacity="1"/>
        <stop offset="1" class="cs-stop ${status}" stop-opacity="${fade}"/>
      </linearGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#csSky)"/>
    <g class="ss-stars">${stars(w, ground - 50, i.wide ? 50 : 30)}</g>
    <path class="ss-near" d="M0 ${ground} Q${w / 2} ${ground - 6} ${w} ${ground} L${w} ${h} L0 ${h} Z"/>
    ${antArt}
    <path class="cs-cable" d="${cable}"/>
    <path class="cs-power ss-glow" d="${cable}"/>
    <path class="cs-power ss-flow" d="${cable}"/>
    ${reflect}
    ${radio(rx, ground, s)}

    <text class="ss-hud" x="24" y="30" font-size="${small}">POWER IN</text>
    <text class="ss-big" x="24" y="${30 + big}" font-size="${big}">${i.powerIn}</text>
    <text class="ss-hud" x="${outX.toFixed(1)}" y="30" text-anchor="end" font-size="${small}">AT THE ANTENNA</text>
    <text class="ss-big" x="${outX.toFixed(1)}" y="${30 + big}" text-anchor="end" font-size="${big}">${i.powerOut}</text>
    <text class="cs-rating ${i.ratingCls}" x="${outX.toFixed(1)}" y="${30 + big + small + 6}" text-anchor="end" font-size="${small}">${i.rating.toUpperCase()} · ${Math.round(i.delivered * 100)}%</text>
    <text class="ss-big cs-loss" x="${mid.toFixed(1)}" y="${run - (i.wide ? 34 : 50)}" text-anchor="middle" font-size="${big * 0.8}">${fmt(-i.lossDb)} dB</text>
    <text class="ss-hud" x="${mid.toFixed(1)}" y="${run - (i.wide ? 16 : 32)}" text-anchor="middle" font-size="${small}">${i.run.toUpperCase()}${reflectText}</text>
    ${brackets(w, h)}
  </svg>`;
  return { svg, ratio: `${w} / ${h}` };
}
