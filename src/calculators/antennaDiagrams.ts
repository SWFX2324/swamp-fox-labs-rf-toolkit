// To-scale drawings of each antenna type. Element lengths are drawn in true
// proportion, with a 6 ft person (when one fits) and a scale bar for size. Parts
// that would vanish at large scales (insulators, feed points, labels) are
// fixed-size symbols. Height above ground isn't part of this tool, so wire
// antennas hang in the air with a break in the line below them.
//
// Each element's wire and tag carry data-el (its index in the design's element
// list), so the cut sheet can highlight it. The current overlay shows where the
// current along each wire is strongest, from the idealized standing wave.

import type { ElementLength } from "../lib/antenna";
import { formatFeetInches } from "../lib/units";

const W = 640;
const H = 320;
/** The ground line's height in the drawing. */
const GY = H - 30;
/** A person for scale, meters. */
const PERSON_M = 1.83;

type Anchor = "start" | "middle" | "end";
type Pt = [number, number];

/** A length in meters to two decimal places, or in centimeters below a meter. */
const metric = (m: number) => (m >= 1 ? `${m.toFixed(2)} m` : `${(m * 100).toFixed(1)} cm`);

/** A length on a rounded tag: feet and inches, then metric, kept inside the drawing. */
function tag(x: number, y: number, m: number, anchor: Anchor = "middle", prefix = "", el?: number): string {
  const main = formatFeetInches(m);
  const sub = metric(m);
  // Rough text widths: monospace 11.5px for the length, 10px for the rest.
  const w = (prefix ? prefix.length * 5.6 + 6 : 0) + main.length * 7 + 6 + sub.length * 5.6 + 18;
  let left = anchor === "middle" ? x - w / 2 : anchor === "start" ? x : x - w;
  left = Math.max(4, Math.min(W - 4 - w, left));
  const top = Math.max(4, Math.min(H - 24, y - 10));
  return (
    `<g class="len"${el === undefined ? "" : ` data-el="${el}"`}><rect x="${left.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="20" rx="10"/>` +
    `<text x="${(left + 9).toFixed(1)}" y="${(top + 14).toFixed(1)}">` +
    (prefix ? `<tspan class="len-sub">${prefix}</tspan><tspan class="len-main" dx="6">${main}</tspan>` : `<tspan class="len-main">${main}</tspan>`) +
    `<tspan class="len-sub" dx="6">${sub}</tspan></text></g>`
  );
}

/** A part's name, with an optional leader line to the part (ending in a dot). */
function part(x: number, y: number, text: string, anchor: Anchor = "middle", leader?: [number, number, number, number]): string {
  const line = leader
    ? `<line class="leader" x1="${leader[0].toFixed(1)}" y1="${leader[1].toFixed(1)}" x2="${leader[2].toFixed(1)}" y2="${leader[3].toFixed(1)}"/><circle class="leader-dot" cx="${leader[2].toFixed(1)}" cy="${leader[3].toFixed(1)}" r="2"/>`
    : "";
  return `${line}<text class="part" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}">${text}</text>`;
}

/** A straight wire from one point to another, tagged with its element. */
const wire = (a: Pt, b: Pt, el?: number, cls = "wire") =>
  `<line class="${cls}"${el === undefined ? "" : ` data-el="${el}"`} x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}"/>`;
/** A closed wire shape through the given corners, tagged with its element. */
const shape = (pts: Pt[], el?: number) =>
  `<path class="wire"${el === undefined ? "" : ` data-el="${el}"`} d="M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" L")} Z"/>`;
/** A small insulator centered on a point. */
const insulator = ([x, y]: Pt) => `<rect class="insulator" x="${(x - 5).toFixed(1)}" y="${(y - 4).toFixed(1)}" width="10" height="8" rx="3"/>`;
/** The feed point: a small box where the line connects. */
const feed = ([x, y]: Pt, w = 14, h = 10) => `<rect class="feed" x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}" rx="3"/>`;
/** A dimension line with arrowheads at both ends. */
const dim = (a: Pt, b: Pt) =>
  `<line class="dim" x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" marker-start="url(#arr)" marker-end="url(#arr)"/>`;
/** A support rope from an end insulator out to the edge of the drawing. */
const rope = (a: Pt, b: Pt) => `<line class="rope" x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}"/>`;

/**
 * A feed line or mast running straight down to the ground, with a break mark
 * partway when the distance isn't drawn to scale. kind picks coax, ladder line
 * or a mast.
 */
function downTo(x: number, y: number, kind: "coax" | "ladder" | "mast", breakIt = true): string {
  const mid = (y + GY) / 2;
  // One unbroken stretch of the line, from y1 down to y2.
  const seg = (y1: number, y2: number) =>
    kind === "ladder"
      ? `<path class="ladder" d="M${x - 5} ${y1} V${y2} M${x + 5} ${y1} V${y2}"/>` +
        Array.from({ length: Math.max(0, Math.floor((y2 - y1) / 14)) }, (_, i) => `<line class="ladder" x1="${x - 5}" x2="${x + 5}" y1="${y1 + 7 + i * 14}" y2="${y1 + 7 + i * 14}"/>`).join("")
      : `<path class="${kind}" d="M${x} ${y1} V${y2}"/>${kind === "coax" ? `<path class="coax-core-line" d="M${x} ${y1} V${y2}"/>` : ""}`;
  if (!breakIt || GY - y < 40) return seg(y, GY);
  // Two short slanted strokes: the drafting sign for "distance not to scale".
  return (
    seg(y, mid - 5) +
    seg(mid + 5, GY) +
    `<path class="break" d="M${x - 9} ${mid - 2} L${x + 9} ${mid - 8} M${x - 9} ${mid + 8} L${x + 9} ${mid + 2}"/>`
  );
}

/** A 6 ft person standing on the ground at x, when they'd be a sensible size at this scale. */
function person(x: number, s: number, maxPx: number): string {
  const h = PERSON_M * s;
  if (h < 10 || h > maxPx) return "";
  const k = h / 100;
  // Drawn in a 100-unit-tall box: head, body, arms and legs.
  return (
    `<g class="person" transform="translate(${x.toFixed(1)} ${GY}) scale(${k.toFixed(4)})">` +
    `<circle cx="0" cy="-90" r="8.5"/><path d="M0 -80 V-42 M0 -42 L-9 0 M0 -42 L9 0 M0 -72 L-12 -50 M0 -72 L12 -50"/></g>` +
    `<text class="part person-label" x="${x.toFixed(1)}" y="${(GY + 18).toFixed(1)}" text-anchor="middle">6 ft</text>`
  );
}

/** The scale bar: the longest round length (in feet or inches) that fits in about 140 px. */
function scaleBar(s: number): string {
  const inches = [1, 2, 3, 6, 12, 24, 36, 60, 120, 240, 600, 1200, 2400];
  const fit = inches.filter((i) => i * 0.0254 * s <= 140);
  const len = fit.length ? fit[fit.length - 1] : inches[0];
  const px = len * 0.0254 * s;
  const label = len >= 12 ? `${len / 12} ft` : `${len} in`;
  const x = W - 16 - px;
  const y = GY + 14;
  return (
    `<g class="scalebar"><path d="M${x.toFixed(1)} ${y - 4} V${y} H${(x + px).toFixed(1)} V${y - 4}"/>` +
    `<text x="${(x + px / 2).toFixed(1)}" y="${y + 12}" text-anchor="middle">${label} (${metric(len * 0.0254)})</text></g>`
  );
}

/**
 * The current overlay along a straight wire: a band whose width follows the
 * current's strength, given as amp(u) from 0 to 1 at each point along the wire
 * (u runs from a to b).
 */
function band(a: Pt, b: Pt, amp: (u: number) => number, maxW = 12): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const N = 40;
  const upper: string[] = [];
  const lower: string[] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const w = (Math.min(1, Math.max(0, amp(u))) * maxW) / 2;
    const x = a[0] + dx * u;
    const y = a[1] + dy * u;
    upper.push(`${(x + nx * w).toFixed(1)} ${(y + ny * w).toFixed(1)}`);
    lower.unshift(`${(x - nx * w).toFixed(1)} ${(y - ny * w).toFixed(1)}`);
  }
  return `<path class="current" d="M${upper.join(" L")} L${lower.join(" L")} Z"/>`;
}

/** The current overlay along a path of straight segments, with amp given against the distance along the whole path (0 to 1). */
function bandPath(pts: Pt[], amp: (u: number) => number, maxW = 12): string {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  let done = 0;
  return lens
    .map((l, i) => {
      const start = done / total;
      done += l;
      return band(pts[i], pts[i + 1], (u) => amp(start + (u * l) / total), maxW);
    })
    .join("");
}

const TAU = 2 * Math.PI;

/** A drawing's markup, and the scale it was drawn at (pixels per meter) for the scale bar. */
interface Drawn {
  body: string;
  s: number;
}

/** A center-fed dipole, to scale; a full-wave one is fed with ladder line. */
function dipole([leg, total]: ElementLength[], full: boolean): Drawn {
  const s = (W - 120) / (2 * leg.lengthM);
  const cx = W / 2;
  const y = 112;
  const l = leg.lengthM * s;
  const L: Pt = [cx - 10 - l, y];
  const R: Pt = [cx + 10 + l, y];
  // Leg current from the feed outward: strongest at the center for a half wave,
  // and at the middle of each leg for a full wave.
  const h = full ? 0.5 : 0.25;
  // The current's strength at a point along a leg (u from the feed to the end).
  const amp = (u: number) => Math.abs(Math.sin(TAU * h * (1 - u)));
  const body = [
    `<g class="currents">${band([cx - 10, y], L, amp)}${band([cx + 10, y], R, amp)}</g>`,
    rope(L, [Math.max(4, L[0] - 40), y - 14]),
    rope(R, [Math.min(W - 4, R[0] + 40), y - 14]),
    downTo(cx, y + 6, full ? "ladder" : "coax"),
    wire(L, [cx - 10, y], 0),
    wire([cx + 10, y], R, 0),
    insulator(L),
    insulator(R),
    feed([cx, y], 20, 12),
    dim([L[0], y - 34], [cx - 10, y - 34]),
    dim([cx + 10, y - 34], [R[0], y - 34]),
    tag((L[0] + cx - 10) / 2, y - 34, leg.lengthM, "middle", "", 0),
    tag((R[0] + cx + 10) / 2, y - 34, leg.lengthM, "middle", "", 0),
    part(cx, y - 60, "Feed point", "middle", [cx, y - 54, cx, y - 8]),
    part(L[0], y + 26, "Insulator", "middle"),
    part(R[0], y + 26, "Insulator", "middle"),
    // The total sits on the right half, clear of the line down the middle.
    tag(cx + 10 + l / 2, y + 30, total.lengthM, "middle", "Total", 1),
    part(cx + 12, GY - 8, full ? "Ladder line to tuner" : "Coax to radio", "start"),
    person(36, s, GY - y - 20),
  ].join("");
  return { body, s };
}

/** An end-fed half-wave, to scale: the radiator, the transformer at the fed end, and a short counterpoise. */
function efhw([radiator, counterpoise]: ElementLength[]): Drawn {
  const slope = (35 * Math.PI) / 180;
  const s = (W - 150) / (radiator.lengthM + counterpoise.lengthM * Math.cos(slope));
  const tx = 50 + counterpoise.lengthM * Math.cos(slope) * s;
  const y = 112;
  const start: Pt = [tx + 22, y];
  const end: Pt = [start[0] + radiator.lengthM * s, y];
  const cpEnd: Pt = [tx - counterpoise.lengthM * Math.cos(slope) * s, y + 13 + counterpoise.lengthM * Math.sin(slope) * s];
  const body = [
    `<g class="currents">${band(start, end, (u) => Math.sin(Math.PI * u))}</g>`,
    rope(end, [Math.min(W - 4, end[0] + 30), y - 14]),
    downTo(tx - 10, y + 13, "coax"),
    wire(start, end, 0),
    wire([tx, y + 13], cpEnd, 1),
    insulator(end),
    `<rect class="feed" x="${(tx - 22).toFixed(1)}" y="${y - 13}" width="44" height="26" rx="4"/>`,
    `<text class="feed-text" x="${tx.toFixed(1)}" y="${y + 4}" text-anchor="middle">49:1</text>`,
    dim([start[0], y - 34], [end[0], y - 34]),
    tag((start[0] + end[0]) / 2, y - 34, radiator.lengthM, "middle", "", 0),
    part((start[0] + end[0]) / 2, y + 22, "Radiator"),
    part(tx, y - 54, "Transformer", "middle", [tx, y - 48, tx, y - 14]),
    part(end[0], y + 26, "Insulator", "middle"),
    tag(Math.max(cpEnd[0], 60), cpEnd[1] + 22, counterpoise.lengthM, "start", "Counterpoise", 1),
    part(tx - 2, GY - 8, "Coax to radio", "start"),
    person(W - 40, s, GY - y - 20),
  ].join("");
  return { body, s };
}

/** A vertical over drooping radials, to scale, on a mast; the 5/8-wave version has a matching coil at its base. */
function vertical([radiator, radials]: ElementLength[], fiveEighths: boolean): Drawn {
  const droop = (45 * Math.PI) / 180;
  const rx = radials.lengthM * Math.cos(droop);
  const ry = radials.lengthM * Math.sin(droop);
  const s = Math.min((W - 260) / (2 * rx), (GY - 120) / (radiator.lengthM + ry));
  const cx = W / 2 + 40;
  const base = 46 + radiator.lengthM * s;
  const top: Pt = [cx, base - radiator.lengthM * s];
  const left: Pt = [cx - rx * s, base + ry * s];
  const right: Pt = [cx + rx * s, base + ry * s];
  const h = fiveEighths ? 0.625 : 0.25;
  // Radiator current from the base up; radial current from the base out.
  const amp = (u: number) => Math.abs(Math.sin(TAU * h * (1 - u)));
  // The current's strength along a radial, from the base out.
  const radialAmp = (u: number) => Math.sin(TAU * 0.25 * (1 - u));
  const coil = fiveEighths
    ? `<path class="wire coil" d="M${cx} ${base} l-6 -3 l12 -4 l-12 -4 l12 -4 l-12 -4 l6 -3"/>`
    : "";
  const radStart = fiveEighths ? base - 22 : base;
  const body = [
    `<g class="currents">${band([cx, radStart], top, amp)}${band([cx, base], left, radialAmp, 9)}${band([cx, base], right, radialAmp, 9)}</g>`,
    `<path class="radial back" d="M${cx} ${base} L${(cx - rx * s * 0.45).toFixed(1)} ${(base + ry * s * 0.35).toFixed(1)} M${cx} ${base} L${(cx + rx * s * 0.45).toFixed(1)} ${(base + ry * s * 0.35).toFixed(1)}"/>`,
    downTo(cx, base + 6, "mast"),
    wire([cx, radStart], top, 0),
    coil,
    wire([cx, base], left, 1),
    wire([cx, base], right, 1),
    feed([cx, base], 14, 9),
    dim([cx + 46, top[1]], [cx + 46, radStart]),
    tag(cx + 56, (top[1] + radStart) / 2, radiator.lengthM, "start", "", 0),
    part(cx - 10, top[1] + 20, "Radiator", "end"),
    fiveEighths ? part(cx + 12, base - 6, "Matching coil", "start") : "",
    part(cx - 16, base - 4, "Feed point", "end"),
    tag(left[0], left[1] + 22, radials.lengthM, "middle", "", 1),
    part(right[0] + 10, right[1] + 4, `Radials ×${radials.count}`, "start"),
    part(cx + 8, GY - 8, "Mast, coax inside", "start"),
    person(40, s, GY - 40),
  ].join("");
  return { body, s };
}

/** An inverted V, to scale: two legs sloping down 45° from a mast-top feed, the ends roped to stakes. */
function invertedV([leg, total, span]: ElementLength[]): Drawn {
  const c = Math.SQRT1_2;
  const s = Math.min((W - 140) / (2 * leg.lengthM * c), (GY - 120) / (leg.lengthM * c));
  const cx = W / 2;
  const top = 64;
  const drop = leg.lengthM * c * s;
  const reach = leg.lengthM * c * s;
  const L: Pt = [cx - 6 - reach, top + drop];
  const R: Pt = [cx + 6 + reach, top + drop];
  const amp = (u: number) => Math.sin((Math.PI / 2) * (1 - u));
  const body = [
    `<g class="currents">${band([cx - 6, top], L, amp)}${band([cx + 6, top], R, amp)}</g>`,
    rope(L, [Math.max(4, L[0] - 24), GY]),
    rope(R, [Math.min(W - 4, R[0] + 24), GY]),
    downTo(cx, top + 6, "mast"),
    wire([cx - 6, top], L, 0),
    wire([cx + 6, top], R, 0),
    insulator(L),
    insulator(R),
    feed([cx, top], 16, 10),
    tag((cx + R[0]) / 2 + 30, (top + R[1]) / 2 - 10, leg.lengthM, "start", "", 0),
    tag((cx + L[0]) / 2 - 30, (top + L[1]) / 2 - 10, leg.lengthM, "end", "", 0),
    part(cx, top - 26, "Feed point", "middle", [cx, top - 20, cx, top - 6]),
    part(cx - 22, top + drop / 2 + 20, "90°", "end"),
    dim([L[0], L[1] + 26], [R[0], R[1] + 26]),
    tag(cx - (R[0] - L[0]) / 4, L[1] + 26, span.lengthM, "middle", "Span", 2),
    tag(cx + (R[0] - L[0]) / 4, L[1] + 26, total.lengthM, "middle", "Total", 1),
    part(cx + 10, GY - 8, "Mast, coax along it", "start"),
    person(36, s, GY - 60),
  ].join("");
  return { body, s };
}

/** A sloping long wire at 30°, to scale: low end at the radio, high end at a support; terminated or not. */
function sloper([wireLen, cp]: ElementLength[], terminated: boolean): Drawn {
  const slope = (30 * Math.PI) / 180;
  const dx = wireLen.lengthM * Math.cos(slope);
  const dy = wireLen.lengthM * Math.sin(slope);
  const s = Math.min((W - 170) / (dx + cp.lengthM * 0.4), (GY - 70) / dy);
  const box: Pt = [90 + cp.lengthM * 0.4 * s, GY - 14];
  const low: Pt = [box[0] + 16, GY - 22];
  const high: Pt = [low[0] + dx * s, low[1] - dy * s];
  const cpEnd: Pt = [box[0] - cp.lengthM * s, GY - 2];
  const amp = terminated ? () => 0.7 : (u: number) => Math.abs(Math.sin(2 * Math.PI * (1 - u)));
  const resTop = high[1];
  const body = [
    `<g class="currents">${band(low, high, amp)}</g>`,
    `<path class="mast" d="M${(high[0] + 18).toFixed(1)} ${(high[1] - 18).toFixed(1)} V${GY}"/>`,
    rope(high, [high[0] + 18, high[1] - 4]),
    wire(low, high, 0),
    insulator(high),
    terminated
      ? `<rect class="feed" x="${(high[0] + 2).toFixed(1)}" y="${(resTop + 10).toFixed(1)}" width="10" height="22" rx="2"/>` +
        `<path class="wire" d="M${high[0].toFixed(1)} ${(high[1] + 4).toFixed(1)} V${(resTop + 10).toFixed(1)} M${(high[0] + 7).toFixed(1)} ${(resTop + 32).toFixed(1)} V${GY}"/>` +
        part(high[0] + 26, resTop + 26, "600 Ω resistor", "start") +
        part(high[0] - 8, GY - 8, "To ground stake", "end")
      : "",
    wire([box[0] - 12, GY - 4], cpEnd, 1),
    `<rect class="feed" x="${(box[0] - 18).toFixed(1)}" y="${(box[1] - 12).toFixed(1)}" width="36" height="22" rx="4"/>`,
    `<text class="feed-text" x="${box[0].toFixed(1)}" y="${(box[1] + 3).toFixed(1)}" text-anchor="middle">${terminated ? "9:1" : "Tuner"}</text>`,
    tag((low[0] + high[0]) / 2 - 20, (low[1] + high[1]) / 2 - 26, wireLen.lengthM, "end", "Wire", 0),
    tag(Math.max(cpEnd[0], 30), GY + 18, cp.lengthM, "start", "Counterpoise", 1),
    part(high[0] + 26, (resTop + GY) / 2 + 20, "Tree or mast", "start"),
    terminated ? part((low[0] + high[0]) / 2 + 20, (low[1] + high[1]) / 2 + 26, "Strongest toward the high end →", "start") : "",
    person(low[0] + dx * s * 0.45, s, GY - 40),
  ].join("");
  return { body, s };
}

/** The Jungle 292, to scale: hung by a rope from the top insulator, three radials sloping down 45° to insulators and ropes. */
function jungle292([radiator, radials]: ElementLength[]): Drawn {
  const droop = (45 * Math.PI) / 180;
  const rx = radials.lengthM * Math.cos(droop);
  const ry = radials.lengthM * Math.sin(droop);
  const s = Math.min((W - 260) / (2 * rx), (GY - 100) / (radiator.lengthM + ry));
  const cx = W / 2 + 40;
  const top: Pt = [cx, 40];
  const base = top[1] + radiator.lengthM * s;
  const left: Pt = [cx - rx * s, base + ry * s];
  const right: Pt = [cx + rx * s, base + ry * s];
  const back: Pt = [cx + rx * s * 0.25, base + ry * s * 0.55];
  const amp = (u: number) => Math.sin((Math.PI / 2) * (1 - u));
  const body = [
    `<g class="currents">${band([cx, base], top, amp)}${band([cx, base], left, amp, 9)}${band([cx, base], right, amp, 9)}</g>`,
    rope(top, [cx, 4]),
    `<path class="radial back" d="M${cx} ${base.toFixed(1)} L${back[0].toFixed(1)} ${back[1].toFixed(1)}"/>`,
    rope(left, [Math.max(4, left[0] - 24), GY]),
    rope(right, [Math.min(W - 4, right[0] + 24), GY]),
    downTo(cx, base + 6, "coax"),
    wire([cx, base], top, 0),
    wire([cx, base], left, 1),
    wire([cx, base], right, 1),
    insulator(top),
    insulator(left),
    insulator(right),
    feed([cx, base], 14, 9),
    dim([cx + 46, top[1]], [cx + 46, base]),
    tag(cx + 56, (top[1] + base) / 2, radiator.lengthM, "start", "", 0),
    part(cx - 10, top[1] + 24, "Radiator", "end"),
    part(cx + 10, 14, "Rope to a limb", "start"),
    part(cx - 16, base - 4, "Feed point", "end"),
    tag(left[0], left[1] + 22, radials.lengthM, "middle", "", 1),
    part(right[0] + 10, right[1] - 8, `Radials ×${radials.count}`, "start"),
    part(cx + 8, GY - 8, "Coax to radio", "start"),
    person(40, s, GY - 40),
  ].join("");
  return { body, s };
}

/** A full-wave loop, to scale, both as a square (a quad) and as a triangle (a delta), side by side. */
function loop([total, square, triangle]: ElementLength[]): Drawn {
  const q = square.lengthM;
  const t = triangle.lengthM;
  const s = Math.min((W - 200) / (q + t), (GY - 110) / Math.max(q, t * 0.866));
  const qx = 90;
  const bottom = 46 + Math.max(q, t * 0.866) * s;
  const sq: Pt[] = [[qx, bottom], [qx, bottom - q * s], [qx + q * s, bottom - q * s], [qx + q * s, bottom]];
  const tx = qx + q * s + 70;
  const tri: Pt[] = [[tx, bottom], [tx + (t * s) / 2, bottom - t * 0.866 * s], [tx + t * s, bottom]];
  // Around the loop from the feed (bottom middle): strongest at the feed and
  // opposite it, nothing a quarter of the way round.
  const amp = (u: number) => Math.abs(Math.cos(TAU * u));
  const sqFeed: Pt = [qx + (q * s) / 2, bottom];
  const triFeed: Pt = [tx + (t * s) / 2, bottom];
  const sqPath: Pt[] = [sqFeed, sq[3], sq[2], sq[1], sq[0], sqFeed];
  const triPath: Pt[] = [triFeed, tri[2], tri[1], tri[0], triFeed];
  const body = [
    `<g class="currents">${bandPath(sqPath, amp, 10)}${bandPath(triPath, amp, 10)}</g>`,
    downTo(sqFeed[0], bottom + 5, "coax"),
    downTo(triFeed[0], bottom + 5, "coax"),
    shape(sq, 1),
    shape(tri, 2),
    feed(sqFeed, 14, 9),
    feed(triFeed, 14, 9),
    tag(qx + (q * s) / 2, bottom - q * s - 18, q, "middle", "Side", 1),
    tag(tx + (t * s) / 2, bottom - t * 0.866 * s - 18, t, "middle", "Side", 2),
    part(qx + (q * s) / 2, bottom - (q * s) / 2, "Square / quad"),
    part(tx + (t * s) / 2, bottom - (t * 0.866 * s) / 3, "Delta"),
    tag((qx + tx + t * s) / 2, bottom + 26, total.lengthM, "middle", "Total wire", 0),
    part(sqFeed[0] + 10, GY - 8, "Coax to radio", "start"),
    person(40, s, GY - 40),
  ].join("");
  return { body, s };
}

/** A J-pole, to scale: the long element, the stub beside it, and where the coax taps on. */
function jpole([long, short, tap]: ElementLength[]): Drawn {
  const s = (GY - 90) / long.lengthM;
  const x = W / 2 + 10;
  const xs = x + 16;
  const bottom = 40 + long.lengthM * s;
  const top = bottom - long.lengthM * s;
  const shortTop = bottom - short.lengthM * s;
  const tapY = bottom - Math.max(6, tap.lengthM * s);
  // The long element: a quarter-wave matching section (a shorted line, current
  // strongest at the bottom), then a half-wave radiator (strongest at its middle).
  const longAmp = (u: number) => {
    const z = 0.75 * (1 - u);
    return z < 0.25 ? Math.abs(Math.cos(TAU * z)) : Math.abs(Math.sin(TAU * (z - 0.25)));
  };
  const body = [
    `<g class="currents">${band([x, bottom], [x, top], (u) => longAmp(1 - u), 10)}${band([xs, bottom], [xs, shortTop], (u) => Math.abs(Math.cos(TAU * 0.25 * u)), 8)}</g>`,
    downTo((x + xs) / 2, bottom + 4, "mast"),
    wire([x, top], [x, bottom], 0),
    wire([x, bottom], [xs, bottom], 1),
    wire([xs, bottom], [xs, shortTop], 1),
    `<path class="tap" data-el="2" d="M${x} ${tapY.toFixed(1)} H${xs}"/>`,
    `<circle class="feed" cx="${x}" cy="${tapY.toFixed(1)}" r="3.5"/><circle class="feed" cx="${xs}" cy="${tapY.toFixed(1)}" r="3.5"/>`,
    dim([x - 40, top], [x - 40, bottom]),
    tag(x - 50, (top + bottom) / 2, long.lengthM, "end", "", 0),
    part(x - 10, top + 24, "Long element", "end"),
    dim([xs + 34, shortTop], [xs + 34, bottom]),
    tag(xs + 44, (shortTop + bottom) / 2 - 12, short.lengthM, "start", "", 1),
    part(xs + 8, shortTop - 6, "Stub", "start"),
    tag(xs + 44, (shortTop + bottom) / 2 + 14, tap.lengthM, "start", "Tap", 2),
    part(x + 30, GY - 8, "Mast, coax inside", "start"),
    person(60, s, GY - 40),
  ].join("");
  return { body, s };
}

/** Quarter-wave and half-wave coax stubs, to scale, measured inside the coax. */
function coaxStub([quarter, half]: ElementLength[]): Drawn {
  const s = (W - 140) / half.lengthM;
  // One stub: a connector and a length of coax with its core showing.
  const stub = (y: number, m: number, el: number) => {
    const x2 = 70 + m * s;
    return (
      `<rect class="connector" x="48" y="${y - 9}" width="22" height="18" rx="3"/>` +
      `<rect class="coax-body" data-el="${el}" x="70" y="${y - 6}" width="${(x2 - 70).toFixed(1)}" height="12" rx="6"/>` +
      `<line class="coax-core" x1="70" y1="${y}" x2="${(x2 - 4).toFixed(1)}" y2="${y}"/>`
    );
  };
  const body = [
    stub(96, quarter.lengthM, 0),
    dim([70, 70], [70 + quarter.lengthM * s, 70]),
    tag(70 + (quarter.lengthM * s) / 2, 70, quarter.lengthM, "middle", "λ/4", 0),
    part(59, 124, "Connector"),
    stub(196, half.lengthM, 1),
    dim([70, 170], [70 + half.lengthM * s, 170]),
    tag(70 + (half.lengthM * s) / 2, 170, half.lengthM, "middle", "λ/2", 1),
    `<text class="note-text" x="${W / 2}" y="246" text-anchor="middle">Length measured inside the coax</text>`,
  ].join("");
  return { body, s };
}

/**
 * The to-scale drawing for an antenna design, with its lengths on tags, a
 * person and a scale bar for size, and the current overlay (shown or hidden by
 * the page). Nothing for a design without one.
 */
export function drawAntenna(designId: string, lengths: ElementLength[]): string {
  const drawn =
    designId === "dipole" ? dipole(lengths, false)
    : designId === "invertedv" ? invertedV(lengths)
    : designId === "sloper-terminated" ? sloper(lengths, true)
    : designId === "sloper-tuner" ? sloper(lengths, false)
    : designId === "jungle292" ? jungle292(lengths)
    : designId === "fullwave" ? dipole(lengths, true)
    : designId === "efhw" ? efhw(lengths)
    : designId === "groundplane" ? vertical(lengths, false)
    : designId === "fiveeighths" ? vertical(lengths, true)
    : designId === "loop" ? loop(lengths)
    : designId === "jpole" ? jpole(lengths)
    : designId === "coaxstub" ? coaxStub(lengths)
    : undefined;
  if (!drawn) return "";
  const upright = designId === "groundplane" || designId === "fiveeighths" || designId === "jpole" || designId === "loop";
  const note =
    designId === "coaxstub" ? "To scale"
    : designId.startsWith("sloper") ? "To scale at a 30° slope"
    : designId === "invertedv" ? "To scale · mast height not shown"
    : upright ? "To scale · mast height not shown"
    : "To scale · height above ground not shown";
  return `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Drawing of the antenna to scale, with its parts and lengths">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path class="arrow" d="M0 1 L10 5 L0 9 z"/>
        </marker>
        <pattern id="ant-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path class="grid" d="M20 0 H0 V20"/>
        </pattern>
      </defs>
      <rect width="${W}" height="${H}" fill="url(#ant-grid)"/>
      ${designId === "coaxstub" ? "" : `<line class="ground" x1="0" y1="${GY}" x2="${W}" y2="${GY}"/>`}
      ${drawn.body}
      ${scaleBar(drawn.s)}
      <text class="scale-note" x="${W - 8}" y="16" text-anchor="end">${note}</text>
    </svg>`;
}
