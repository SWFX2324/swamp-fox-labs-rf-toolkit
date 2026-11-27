// Flat pattern charts beside the 3D view, the way antenna datasheets show them:
// a horizontal cut (seen from above) and a vertical cut (seen from the side,
// through the strongest direction). Each marks the half-power beamwidth and
// reads out the level at the angle the pointer is on. Built from the same
// idealized pattern as the 3D view, so the two always agree.

import { toDb } from "../lib/antennaPattern";

const SIZE = 220;
const C = SIZE / 2;
const R = 88;
const FLOOR = -30;

/** The pattern as the 3D view takes it: field at an angle from straight up (theta) and around (phi). */
export type PatternField = (thetaDeg: number, phiDeg: number) => number;

/** A level in dB (0 to FLOOR) as a distance from the chart's center. */
const radius = (db: number) => (R * (Math.max(FLOOR, db) - FLOOR)) / -FLOOR;

/** A point on the chart at a screen angle (0 to the right, counterclockwise) and a level. */
function at(angleDeg: number, db: number): [number, number] {
  const a = (angleDeg * Math.PI) / 180;
  const r = radius(db);
  return [C + r * Math.cos(a), C - r * Math.sin(a)];
}

/**
 * The width of the beam around its strongest angle: how many whole degrees on
 * either side stay within 3 dB of the peak. Undefined when every angle does
 * (an omni cut). from and to limit the search, for a half-circle cut.
 */
function beamwidth(db: number[], from = 0, to = 359): { width?: number; peak: number } {
  let peak = from;
  for (let a = from; a <= to; a++) if (db[a] > db[peak]) peak = a;
  if (db.slice(from, to + 1).every((v) => v >= db[peak] - 3)) return { peak };
  let width = 1;
  for (let step = 1; step < 360; step++) {
    const a = (peak + step) % 360;
    if (db[a] < db[peak] - 3 || a < from || a > to) break;
    width++;
  }
  for (let step = 1; step < 360; step++) {
    const a = (peak - step + 360) % 360;
    if (db[a] < db[peak] - 3 || a < from || a > to) break;
    width++;
  }
  return { width, peak };
}

/** One chart: rings at 0, −10, −20 and −30 dB, spokes every 30°, and the pattern. */
function chartSvg(db: number[], ground: boolean, glyph: string, label: string): string {
  const rings = [0, -10, -20, -30].map((v) => `<circle class="polar-ring" cx="${C}" cy="${C}" r="${Math.max(0.5, radius(v)).toFixed(1)}"/>`).join("");
  const spokes = Array.from({ length: 6 }, (_, i) => {
    const [x, y] = at(i * 30, 0);
    const [x2, y2] = at(i * 30 + 180, 0);
    return `<line class="polar-spoke" x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  }).join("");
  const ringLabels = [-10, -20].map((v) => `<text class="polar-tick" x="${C + 3}" y="${(C - radius(v) - 2).toFixed(1)}">${v}</text>`).join("");
  const pts = db.map((v, a) => at(a, v).map((n) => n.toFixed(1)).join(" "));
  const earth = ground ? `<rect class="polar-earth" x="0" y="${C}" width="${SIZE}" height="${C}"/>` : "";
  return `<svg viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-label="${label}">
    ${earth}${rings}${spokes}${ringLabels}
    <path class="polar-curve" d="M${pts.join(" L")} Z"/>
    ${glyph}
    <line class="polar-cursor" x1="${C}" y1="${C}" x2="${C}" y2="${C}" hidden/>
    <circle class="polar-dot" r="3.5" cx="${C}" cy="${C}" hidden/>
    <text class="polar-read" x="${SIZE - 6}" y="16" text-anchor="end"></text>
  </svg>`;
}

/** The pattern's two cuts in dB below the overall peak, one value per degree. */
function cuts(field: PatternField, ground: boolean): { h: number[]; v: number[]; front: number } {
  const hRaw = Array.from({ length: 360 }, (_, a) => field(90, a));
  let front = 0;
  for (let a = 1; a < 360; a++) if (hRaw[a] > hRaw[front] + 1e-9) front = a;
  // The vertical cut, through the strongest horizontal direction: screen angle
  // 0 is the horizon that way, 90 straight up, 180 the horizon behind.
  const vRaw = Array.from({ length: 360 }, (_, e) => {
    if (e <= 90) return field(90 - e, front);
    if (e <= 180) return field(e - 90, front + 180);
    if (e < 270) return ground ? 0 : field(90 + (e - 180), front + 180);
    return ground ? 0 : field(90 + (360 - e), front);
  });
  const peak = Math.max(...hRaw, ...vRaw) || 1;
  return { h: hRaw.map((x) => toDb(x / peak, FLOOR)), v: vRaw.map((x) => toDb(x / peak, FLOOR)), front };
}

/**
 * The polar charts' container and a show() to draw them for an antenna, or
 * hide them when there's no pattern. horizontalWire says whether the antenna
 * lies along the horizontal chart's left-right axis (wires and loops) or
 * stands upright (a dot at the center).
 */
export function createPolarCharts(): { element: HTMLElement; show(field: PatternField | undefined, opts?: { ground: boolean; horizontalWire: boolean }): void } {
  const element = document.createElement("div");
  element.className = "polar-charts";
  element.hidden = true;

  // Follows the pointer on a chart: a line to the curve, a dot, and the level there.
  const bindReadout = (fig: HTMLElement, db: number[], words: (angle: number) => string) => {
    const svg = fig.querySelector("svg")!;
    const cursor = svg.querySelector<SVGLineElement>(".polar-cursor")!;
    const dot = svg.querySelector<SVGCircleElement>(".polar-dot")!;
    const read = svg.querySelector<SVGTextElement>(".polar-read")!;
    // Shows the reading for the angle under the pointer.
    const move = (e: PointerEvent) => {
      const box = svg.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * SIZE - C;
      const y = C - ((e.clientY - box.top) / box.height) * SIZE;
      const angle = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360) % 360;
      const [px, py] = at(angle, db[angle]);
      const [ex, ey] = at(angle, 0);
      cursor.setAttribute("x2", ex.toFixed(1));
      cursor.setAttribute("y2", ey.toFixed(1));
      dot.setAttribute("cx", px.toFixed(1));
      dot.setAttribute("cy", py.toFixed(1));
      cursor.removeAttribute("hidden");
      dot.removeAttribute("hidden");
      read.textContent = `${words(angle)} · ${db[angle] <= FLOOR ? "below −30" : db[angle].toFixed(1)} dB`;
    };
    // Clears the reading when the pointer leaves.
    const leave = () => {
      cursor.setAttribute("hidden", "");
      dot.setAttribute("hidden", "");
      read.textContent = "";
    };
    svg.addEventListener("pointermove", move);
    svg.addEventListener("pointerdown", move);
    svg.addEventListener("pointerleave", leave);
  };

  return {
    element,
    // Draws both charts for an antenna's pattern, or hides them when it has none.
    show(field, opts = { ground: false, horizontalWire: true }) {
      element.hidden = !field;
      if (!field) {
        element.replaceChildren();
        return;
      }
      const { h, v } = cuts(field, opts.ground);
      const hBeam = beamwidth(h);
      const vBeam = opts.ground ? beamwidth(v, 0, 180) : beamwidth(v);
      const glyph = opts.horizontalWire
        ? `<line class="polar-antenna" x1="${C - 22}" y1="${C}" x2="${C + 22}" y2="${C}"/>`
        : `<circle class="polar-antenna-dot" cx="${C}" cy="${C}" r="4"/>`;
      const vGlyph = opts.horizontalWire ? `<circle class="polar-antenna-dot" cx="${C}" cy="${C}" r="4"/>` : `<line class="polar-antenna" x1="${C}" y1="${C + 18}" x2="${C}" y2="${C - 18}"/>`;
      const elevation = vBeam.peak <= 90 ? vBeam.peak : 180 - vBeam.peak;
      element.innerHTML = `
        <figure class="polar">
          ${chartSvg(h, false, glyph, "Horizontal pattern, seen from above")}
          <figcaption><b>Horizontal</b><span>Seen from above</span><span class="polar-stat">${hBeam.width ? `Beamwidth ${hBeam.width}°` : "Same all round"}</span></figcaption>
        </figure>
        <figure class="polar">
          ${chartSvg(v, opts.ground, vGlyph, "Vertical pattern, seen from the side")}
          <figcaption><b>Vertical</b><span>Seen from the side</span><span class="polar-stat">${elevation === 0 ? "Strongest at the horizon" : `Strongest ${elevation}° up`}${vBeam.width ? ` · ${vBeam.width}° wide` : ""}</span></figcaption>
        </figure>`;
      const [hFig, vFig] = element.querySelectorAll<HTMLElement>(".polar");
      bindReadout(hFig, h, (a) => {
        if (!opts.horizontalWire) return `${a}°`;
        // The angle from the antenna's line, whichever way round.
        const d = Math.abs(((a + 180) % 360) - 180);
        return `${Math.min(d, 180 - d)}° off the antenna's line`;
      });
      bindReadout(vFig, v, (a) => {
        const up = a <= 180 ? (a <= 90 ? a : 180 - a) : -(a < 270 ? a - 180 : 360 - a);
        return up >= 0 ? `${up}° up` : `${-up}° down`;
      });
    },
  };
}
