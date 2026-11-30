// The banner across the top of Home and About, in the night-sky style of the
// tools' scenes: ridgelines, a mast, a few mesh nodes linked along the ridge, a
// portable terminal and its beam up to a satellite. The art sits to the right so
// the page's own heading reads on the darker left side.

import { ridge, satellite, stars, terminal } from "./satScene";

const W = 1200;
const H = 220;

/** A node on the ridge: a short mast with a glowing tip. */
const node = (x: number, y: number) =>
  `<line class="bn-mast" x1="${x}" y1="${y}" x2="${x}" y2="${y - 22}"/><circle class="bn-node" cx="${x}" cy="${y - 24}" r="3.5"/>`;

/** The banner art as SVG; it fills its box and crops from the left on narrow screens. */
export function bannerArt(): string {
  const ground = 190;
  const nodes: [number, number][] = [
    [640, 128],
    [760, 112],
    [880, 134],
  ];
  const links = nodes
    .slice(1)
    .map(([x, y], k) => {
      const [px, py] = nodes[k];
      return `<line class="bn-link ss-flow" x1="${px}" y1="${py - 24}" x2="${x}" y2="${y - 24}"/>`;
    })
    .join("");
  const term = { x: 1010, y: ground - 46, s: 0.6 };
  const sat = { x: 1110, y: 46 };
  return `
  <svg class="ss bn" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="bnSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#070d18"/>
        <stop offset="0.7" stop-color="#14263d"/>
        <stop offset="1" stop-color="#2a4560"/>
      </linearGradient>
      <linearGradient id="bnFade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#070d18" stop-opacity=".92"/>
        <stop offset="0.45" stop-color="#070d18" stop-opacity=".35"/>
        <stop offset="0.7" stop-color="#070d18" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#bnSky)"/>
    <g class="ss-stars">${stars(W, ground - 60, 90)}</g>
    <path class="ss-far" d="${ridge(W, ground - 20, H, [[0, 40], [0.15, 70], [0.3, 46], [0.45, 84], [0.55, 62], [0.63, 92], [0.72, 70], [0.85, 58], [1, 74]])}"/>
    <path class="ss-mid" d="${ridge(W, ground - 2, H, [[0, 20], [0.2, 30], [0.4, 18], [0.6, 26], [0.8, 14], [1, 24]])}"/>
    <path class="ss-near" d="M0 ${ground} Q${W / 2} ${ground - 8} ${W} ${ground} L${W} ${H} L0 ${H} Z"/>
    ${links}${nodes.map(([x, y]) => node(x, y)).join("")}
    <line class="bn-beam ss-glow" x1="${term.x + 20}" y1="${term.y - 30}" x2="${sat.x - 6}" y2="${sat.y + 22}"/>
    <line class="bn-beam ss-flow" x1="${term.x + 20}" y1="${term.y - 30}" x2="${sat.x - 6}" y2="${sat.y + 22}"/>
    ${satellite(sat.x, sat.y, 0.42)}
    ${terminal(term.x, term.y, term.s, 34)}
    <rect width="${W}" height="${H}" fill="url(#bnFade)"/>
  </svg>`;
}

/** A banner section: the art behind a heading and a line of text. */
export function banner(title: string, line: string, extra = ""): string {
  return `
  <section class="banner">
    ${bannerArt()}
    <div class="banner-text">
      <h1>${title}</h1>
      <p>${line}</p>
      ${extra}
    </div>
  </section>`;
}
