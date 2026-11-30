// The Terminal Pointing pictures, in the same night-sky style as the Satellite
// Link scene: a compass dial with the azimuth, magnetic north and the turn from
// true north, and a side view with the terminal's dish tilted to the elevation
// and its beam rising to the satellite. Both are 320 units wide so they stack
// at the same scale.

import { feedPoint, ridge, satellite, stars, terminal } from "./satScene";

export interface PointingView {
  azTrue: number;
  azMag: number;
  /** Degrees east (positive) or west of true north. */
  declination: number;
  elevation: number;
  /** A compass point like "SSW". */
  point: string;
}

const W = 320;

/** A number to the given decimal places, with a true minus sign for negatives. */
const fmt = (v: number, digits = 1) =>
  `${v < 0 ? "−" : ""}${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

/** "good", "marginal" or "fail", from the elevation: below the horizon fails, under 10° is marginal. */
const elevationClass = (el: number) => (el <= 0 ? "fail" : el < 10 ? "marginal" : "good");

/** Corner brackets just inside a frame w by h. */
const brackets = (w: number, h: number) => {
  const b = 18;
  const m = 8;
  return `<path class="ss-bracket" d="M${m} ${m + b} V${m} H${m + b} M${w - m - b} ${m} H${w - m} V${m + b} M${w - m} ${h - m - b} V${h - m} H${w - m - b} M${m + b} ${h - m} H${m} V${h - m - b}"/>`;
};

/** A small label over a big value, for a corner of the frame. */
const readout = (x: number, y: number, anchor: "start" | "end", label: string, value: string, cls = "") =>
  `<text class="ss-hud" x="${x}" y="${y}" text-anchor="${anchor}" font-size="10">${label}</text>
   <text class="ss-big ${cls}" x="${x}" y="${y + 20}" text-anchor="${anchor}" font-size="19">${value}</text>`;

/** The compass dial: 5° ticks, numbers every 30°, the azimuth beam ending at the satellite, and magnetic north. */
function compass(v: PointingView): string {
  const h = 320;
  const cx = 160;
  const cy = 164;
  const r = 112;
  // A point at a bearing (0 up, clockwise) and a distance from the center.
  const at = (bearing: number, d: number) => {
    const a = (bearing * Math.PI) / 180;
    return [cx + d * Math.sin(a), cy - d * Math.cos(a)].map((n) => n.toFixed(1));
  };
  let ticks = "";
  for (let b = 0; b < 360; b += 5) {
    const len = b % 30 === 0 ? 12 : 6;
    const [x1, y1] = at(b, r);
    const [x2, y2] = at(b, r - len);
    ticks += `<line class="sp-tick${b % 30 === 0 ? " major" : ""}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    if (b % 30 === 0 && b % 90 !== 0) {
      const [tx, ty] = at(b, r + 13);
      ticks += `<text class="sp-num" x="${tx}" y="${(Number(ty) + 3.5).toFixed(1)}" text-anchor="middle">${b}</text>`;
    }
  }
  const cardinals = (["N", "E", "S", "W"] as const)
    .map((l, i) => {
      const [x, y] = at(i * 90, r + 14);
      return `<text class="sp-cardinal${l === "N" ? " north" : ""}" x="${x}" y="${(Number(y) + 5).toFixed(1)}" text-anchor="middle">${l}</text>`;
    })
    .join("");

  // The sweep from true north round to the azimuth, clockwise.
  const sweepR = 48;
  const [sx, sy] = at(0, sweepR);
  const [ex, ey] = at(v.azTrue, sweepR);
  const sweep = v.azTrue > 0.5 ? `<path class="sp-sweep" d="M${cx} ${cy} L${sx} ${sy} A${sweepR} ${sweepR} 0 ${v.azTrue > 180 ? 1 : 0} 1 ${ex} ${ey} Z"/>` : "";

  const cls = elevationClass(v.elevation);
  const [bx, by] = at(v.azTrue, r - 16);

  const beam = `<line class="sp-beam ${cls} ss-glow" x1="${cx}" y1="${cy}" x2="${bx}" y2="${by}"/>
    <line class="sp-beam ${cls} ss-flow" x1="${cx}" y1="${cy}" x2="${bx}" y2="${by}"/>`;
  const sat = v.elevation > 0 ? satellite(Number(bx), Number(by), 0.17) : `<circle class="sp-end ${cls}" cx="${bx}" cy="${by}" r="4"/>`;

  const [m1x, m1y] = at(v.declination, r + 2);
  const [m2x, m2y] = at(v.declination, r - 20);
  const [mlx, mly] = at(v.declination, r - 30);
  const mag = `<line class="sp-mag" x1="${m1x}" y1="${m1y}" x2="${m2x}" y2="${m2y}"/>
    <text class="sp-mag-text" x="${mlx}" y="${(Number(mly) + 3.5).toFixed(1)}" text-anchor="middle">MN</text>`;

  const decl = `${fmt(Math.abs(v.declination))}° ${v.declination >= 0 ? "E" : "W"}`;
  return `
  <svg class="ss sp" viewBox="0 0 ${W} ${h}" role="img" aria-label="Azimuth ${fmt(v.azTrue)} degrees true, ${fmt(v.azMag)} degrees on a compass">
    <defs>
      <radialGradient id="spDial" cx="0.5" cy="0.52" r="0.7">
        <stop offset="0" stop-color="#16283e"/>
        <stop offset="1" stop-color="#070d18"/>
      </radialGradient>
    </defs>
    <rect width="${W}" height="${h}" fill="url(#spDial)"/>
    <g class="ss-stars">${stars(W, h, 40)}</g>
    <circle class="sp-face" cx="${cx}" cy="${cy}" r="${r}"/>
    <circle class="ss-reticle" cx="${cx}" cy="${cy}" r="${r - 34}"/>
    ${sweep}${ticks}${cardinals}${mag}${beam}${sat}
    <circle class="sp-hub" cx="${cx}" cy="${cy}" r="4"/>
    ${readout(18, 26, "start", "TRUE", `${fmt(v.azTrue)}°`)}
    ${readout(W - 18, 26, "end", "COMPASS", `${fmt(v.azMag)}°`)}
    <text class="ss-hud" x="18" y="${h - 16}" font-size="10">DECL ${decl}</text>
    <text class="ss-hud" x="${W - 18}" y="${h - 16}" text-anchor="end" font-size="10">${v.point}</text>
    ${brackets(W, h)}
  </svg>`;
}

/** The side view: the dish tilted to the elevation, the beam from its feed, and the angle off the horizon. */
function sideView(v: PointingView): string {
  const h = 210;
  const ground = 178;
  const s = 0.5;
  const tx = 74;
  const ty = ground - 74 * s - 2;
  const el = Math.max(0, Math.min(90, v.elevation));
  const tilt = 90 - el;
  const feed = feedPoint(tx, ty, s, tilt, 0);
  const cls = elevationClass(v.elevation);
  const a = (el * Math.PI) / 180;

  // The beam runs from the feed until it meets the frame's top or right side.
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const reach = Math.min(cos > 1e-6 ? (W - 46 - feed.x) / cos : Infinity, sin > 1e-6 ? (feed.y - 44) / sin : Infinity);
  const end = { x: feed.x + reach * cos, y: feed.y - reach * sin };

  // The angle marked between the horizon and the beam.
  const arcR = 52;
  const arcEnd = { x: feed.x + arcR * cos, y: feed.y - arcR * sin };
  const mid = (el / 2) * (Math.PI / 180);
  const labelR = arcR + 16;
  const arc =
    v.elevation > 0
      ? `<path class="sp-angle" d="M${(feed.x + arcR).toFixed(1)} ${feed.y.toFixed(1)} A${arcR} ${arcR} 0 0 0 ${arcEnd.x.toFixed(1)} ${arcEnd.y.toFixed(1)}"/>
         <text class="sp-angle-text" x="${(feed.x + labelR * Math.cos(mid)).toFixed(1)}" y="${(feed.y - labelR * Math.sin(mid) + 4).toFixed(1)}">${fmt(v.elevation)}°</text>`
      : "";
  const beam =
    v.elevation > 0
      ? `<line class="sp-beam ${cls} ss-glow" x1="${feed.x.toFixed(1)}" y1="${feed.y.toFixed(1)}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}"/>
         <line class="sp-beam ${cls} ss-flow" x1="${feed.x.toFixed(1)}" y1="${feed.y.toFixed(1)}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}"/>
         ${satellite(end.x, end.y, 0.2)}`
      : `<text class="sp-below" x="${W / 2 + 40}" y="${ground - 60}" text-anchor="middle">BELOW HORIZON</text>`;

  return `
  <svg class="ss sp" viewBox="0 0 ${W} ${h}" role="img" aria-label="Dish tilted ${fmt(v.elevation)} degrees above the horizon">
    <defs>
      <linearGradient id="spSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#070d18"/>
        <stop offset="0.7" stop-color="#14263d"/>
        <stop offset="1" stop-color="#2a4560"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${h}" fill="url(#spSky)"/>
    <g class="ss-stars">${stars(W, ground - 40, 34)}</g>
    <path class="ss-far" d="${ridge(W, ground - 2, h, [[0, 14], [0.2, 22], [0.45, 10], [0.7, 18], [1, 8]])}"/>
    <path class="ss-near" d="M0 ${ground} Q${W / 2} ${ground - 6} ${W} ${ground} L${W} ${h} L0 ${h} Z"/>
    <line class="sp-horizon" x1="${feed.x.toFixed(1)}" y1="${feed.y.toFixed(1)}" x2="${W - 20}" y2="${feed.y.toFixed(1)}"/>
    ${arc}${beam}
    ${terminal(tx, ty, s, tilt)}
    ${readout(18, 26, "start", "ELEVATION", `${fmt(v.elevation)}°`, cls === "fail" ? "sp-fail" : "")}
    ${brackets(W, h)}
  </svg>`;
}

/** Both pointing pictures, stacked. */
export function pointingScene(v: PointingView): string {
  return `${compass(v)}${sideView(v)}`;
}
