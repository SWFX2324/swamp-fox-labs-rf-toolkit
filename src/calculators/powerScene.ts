// The Power picture, in the same night-sky style as the Satellite Link scene: a
// portable generator, and a meter of its rating filled by each item on the
// plan, with the planning limit marked. Two layouts: wide, and a taller one for
// phones.

import { stars } from "./satScene";

export interface PowerSceneInput {
  wide: boolean;
  /** Each counted item: its name and its share of the generator's rating. */
  segments: { name: string; share: number; watts: string }[];
  /** Load on the generator(s), 0 to 1 or more. */
  fraction: number;
  /** Planning limit, 0 to 1. */
  limit: number;
  totalLoad: string;
  /** Like "5 kW" or "2 × 60 kW". */
  generator: string;
}

/** Text safe to put inside SVG. */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A portable generator in a tube frame, its bottom-left corner at x, ground. */
function generator(x: number, ground: number, s: number): string {
  return `
  <g class="ps-gen" transform="translate(${x} ${ground}) scale(${s})">
    <ellipse class="ss-shadow" cx="60" cy="0" rx="66" ry="6"/>
    <rect class="ps-tank" x="14" y="-84" width="92" height="20" rx="8"/>
    <rect class="ps-cap" x="80" y="-90" width="14" height="7" rx="2"/>
    <rect class="ps-body" x="8" y="-66" width="104" height="50" rx="5"/>
    <rect class="ps-panel" x="16" y="-58" width="44" height="34" rx="3"/>
    <rect class="ps-outlet" x="22" y="-50" width="12" height="10" rx="2"/><rect class="ps-outlet" x="40" y="-50" width="12" height="10" rx="2"/>
    <circle class="ps-lamp" cx="28" cy="-31" r="2.6"/>
    <path class="ps-vent" d="M70 -56 H104 M70 -48 H104 M70 -40 H104 M70 -32 H104"/>
    <path class="ps-frame" d="M2 -10 V-92 Q2 -98 8 -98 H112 Q118 -98 118 -92 V-10"/>
    <circle class="ps-wheel" cx="22" cy="-9" r="9"/><circle class="ps-wheel" cx="98" cy="-9" r="9"/>
  </g>`;
}

/** Corner brackets just inside a frame w by h. */
const brackets = (w: number, h: number) => {
  const b = 18;
  const m = 8;
  return `<path class="ss-bracket" d="M${m} ${m + b} V${m} H${m + b} M${w - m - b} ${m} H${w - m} V${m + b} M${w - m} ${h - m - b} V${h - m} H${w - m - b} M${m + b} ${h - m} H${m} V${h - m - b}"/>`;
};

/** The power picture as SVG, and its width to height ratio. */
export function powerScene(i: PowerSceneInput): { svg: string; ratio: string } {
  const w = i.wide ? 800 : 400;
  const h = i.wide ? 184 : 250;
  const ground = h - 26;
  const big = i.wide ? 24 : 20;
  const small = 11;
  // The meter: wide sits right of the generator; narrow runs the full width above it.
  const bx = i.wide ? 210 : 24;
  const bw = i.wide ? w - bx - 30 : w - 48;
  const by = i.wide ? 104 : 106;
  const bh = 26;
  const genX = i.wide ? 40 : 24;
  const genS = i.wide ? 1.1 : 0.62;

  // Each item's slice of the meter, with a 2px gap between slices.
  const over = i.fraction > i.limit;
  let x = bx;
  const slices = i.segments
    .map((seg) => {
      const sw = Math.max(0, Math.min(bx + bw - x, seg.share * bw));
      // The item's name inside its slice when there's room, cut short to fit.
      const room = Math.floor((sw - 10) / 6.2);
      const name = seg.name || "Item";
      const label = room >= 4 ? `<text class="ps-slice-text" x="${(x + 5).toFixed(1)}" y="${by + bh / 2 + 3.5}" font-size="10">${esc(name.length > room ? `${name.slice(0, room - 1)}…` : name)}</text>` : "";
      const r = `<g class="ps-slice-g"><rect class="ps-slice${over ? " over" : ""}" x="${x.toFixed(1)}" y="${by}" width="${Math.max(0, sw - 2).toFixed(1)}" height="${bh}" rx="2"/>${label}<title>${esc(name)}: ${seg.watts}</title></g>`;
      x += sw;
      return r;
    })
    .join("");

  const ticks = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const tx = bx + f * bw;
      return `<line class="ps-tick" x1="${tx}" y1="${by + bh + 4}" x2="${tx}" y2="${by + bh + 10}"/>
        <text class="ss-hud" x="${tx}" y="${by + bh + 24}" text-anchor="${f === 0 ? "start" : f === 1 ? "end" : "middle"}" font-size="${small - 1}">${f * 100}%</text>`;
    })
    .join("");
  const lx = bx + i.limit * bw;
  const limitMark = `<line class="ps-limit" x1="${lx.toFixed(1)}" y1="${by - 10}" x2="${lx.toFixed(1)}" y2="${by + bh + 4}"/>
    <text class="ps-limit-text" x="${(lx - 4).toFixed(1)}" y="${by - 14}" text-anchor="end" font-size="${small - 1}">LIMIT ${Math.round(i.limit * 100)}%</text>`;

  const readY = 30;
  const svg = `
  <svg class="ss ps" viewBox="0 0 ${w} ${h}" role="img" aria-label="Total load ${esc(i.totalLoad)} on a ${esc(i.generator)} generator, ${Math.round(i.fraction * 100)}% loaded">
    <defs>
      <linearGradient id="psSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#070d18"/>
        <stop offset="0.7" stop-color="#14263d"/>
        <stop offset="1" stop-color="#2a4560"/>
      </linearGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#psSky)"/>
    <g class="ss-stars">${stars(w, ground - 40, i.wide ? 46 : 30)}</g>
    <path class="ss-near" d="M0 ${ground} Q${w / 2} ${ground - 5} ${w} ${ground} L${w} ${h} L0 ${h} Z"/>
    ${generator(genX, ground, genS)}
    <rect class="ps-track" x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="3"/>
    ${slices}
    ${limitMark}
    ${ticks}
    <text class="ss-hud" x="${bx}" y="${readY}" font-size="${small}">TOTAL LOAD</text>
    <text class="ss-big" x="${bx}" y="${readY + big}" font-size="${big}">${esc(i.totalLoad)}</text>
    <text class="ss-hud" x="${bx + bw}" y="${readY}" text-anchor="end" font-size="${small}">GENERATOR</text>
    <text class="ss-big" x="${bx + bw}" y="${readY + big}" text-anchor="end" font-size="${big}">${esc(i.generator)}</text>
    <text class="ps-loaded${over ? " ps-over" : ""}" x="${bx + bw}" y="${readY + big + small + 6}" text-anchor="end" font-size="${small}">${Math.round(i.fraction * 100)}% LOADED</text>
    ${brackets(w, h)}
  </svg>`;
  return { svg, ratio: `${w} / ${h}` };
}
