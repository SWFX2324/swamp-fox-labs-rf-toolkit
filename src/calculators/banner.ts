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
        <stop offset="0" class="sky-top"/>
        <stop offset="0.7" class="sky-mid"/>
        <stop offset="1" class="sky-low"/>
      </linearGradient>
      <linearGradient id="bnFade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" class="sky-top" stop-opacity=".92"/>
        <stop offset="0.45" class="sky-top" stop-opacity=".35"/>
        <stop offset="0.7" class="sky-top" stop-opacity="0"/>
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

/** A banner section: the art behind a heading and a line of text (none when blank). */
export function banner(title: string, line: string, extra = "", art = bannerArt()): string {
  return `
  <section class="banner">
    ${art}
    <div class="banner-text">
      <h1>${title}</h1>
      ${line ? `<p>${line}</p>` : ""}
      ${extra}
    </div>
  </section>`;
}

/** A network on the ridge: an uplink to the cloud, a router, two switches, a server rack and computers, cabled with traffic moving. */
export function networkArt(): string {
  const ground = 190;
  const dev = (x: number, y: number, w: number, h: number) => `<rect class="bn-dev" x="${x - w / 2}" y="${y - h}" width="${w}" height="${h}" rx="3"/>`;
  const lights = (x: number, y: number, count: number, gap: number) =>
    Array.from({ length: count }, (_, i) => `<circle class="bn-led" cx="${x + i * gap}" cy="${y}" r="1.6"/>`).join("");
  const pc = (x: number) =>
    `<rect class="bn-dev" x="${x - 15}" y="${ground - 34}" width="30" height="20" rx="2"/><rect class="bn-screen" x="${x - 12}" y="${ground - 31}" width="24" height="14" rx="1"/><path class="bn-mast" d="M${x} ${ground - 14}v8m-8 0h16"/>`;
  const cable = (d: string) => `<path class="bn-link" d="${d}"/><path class="bn-link ss-flow" d="${d}"/>`;
  const router = { x: 940, y: 112 };
  const swA = { x: 820, y: 146 };
  const swB = { x: 1070, y: 150 };
  const rack = { x: 690 };
  return `
  <svg class="ss bn" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="bnSkyN" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" class="sky-top"/>
        <stop offset="0.7" class="sky-mid"/>
        <stop offset="1" class="sky-low"/>
      </linearGradient>
      <linearGradient id="bnFadeN" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" class="sky-top" stop-opacity=".92"/>
        <stop offset="0.45" class="sky-top" stop-opacity=".35"/>
        <stop offset="0.7" class="sky-top" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#bnSkyN)"/>
    <g class="ss-stars">${stars(W, ground - 60, 90)}</g>
    <path class="ss-far" d="${ridge(W, ground - 20, H, [[0, 40], [0.15, 70], [0.3, 46], [0.45, 84], [0.55, 62], [0.63, 92], [0.72, 70], [0.85, 58], [1, 74]])}"/>
    <path class="ss-mid" d="${ridge(W, ground - 2, H, [[0, 20], [0.2, 30], [0.4, 18], [0.6, 26], [0.8, 14], [1, 24]])}"/>
    <path class="ss-near" d="M0 ${ground} Q${W / 2} ${ground - 8} ${W} ${ground} L${W} ${H} L0 ${H} Z"/>
    <path class="bn-cloud" d="M1080 52a14 14 0 0 1 26-8 12 12 0 0 1 22 6 10 10 0 0 1-2 20h-44a10 10 0 0 1-2-18z"/>
    <line class="bn-beam ss-glow" x1="${router.x + 12}" y1="${router.y - 22}" x2="1086" y2="68"/>
    <line class="bn-beam ss-flow" x1="${router.x + 12}" y1="${router.y - 22}" x2="1086" y2="68"/>
    ${cable(`M${router.x - 20} ${router.y} L${swA.x + 20} ${swA.y - 14}`)}
    ${cable(`M${router.x + 20} ${router.y} L${swB.x - 20} ${swB.y - 14}`)}
    ${cable(`M${swA.x - 40} ${swA.y - 7} L${rack.x + 18} ${swA.y - 7}`)}
    ${cable(`M${swA.x - 16} ${swA.y} L770 ${ground - 34}`)}
    ${cable(`M${swA.x + 16} ${swA.y} L870 ${ground - 34}`)}
    ${cable(`M${swB.x - 16} ${swB.y} L1030 ${ground - 34}`)}
    ${cable(`M${swB.x + 16} ${swB.y} L1110 ${ground - 34}`)}
    <rect class="bn-dev" x="${rack.x - 18}" y="${ground - 84}" width="36" height="84" rx="3"/>
    ${[0, 1, 2, 3, 4, 5].map((k) => `<rect class="bn-unit" x="${rack.x - 14}" y="${ground - 80 + k * 13}" width="28" height="10" rx="1.5"/>${lights(rack.x - 9, ground - 75 + k * 13, 3, 5)}`).join("")}
    ${dev(router.x, router.y + 12, 48, 24)}<path class="bn-mast" d="M${router.x - 12} ${router.y - 12}v-12m24 12v-12"/>${lights(router.x - 14, router.y, 5, 7)}
    ${dev(swA.x, swA.y, 84, 14)}${lights(swA.x - 32, swA.y - 7, 9, 8)}
    ${dev(swB.x, swB.y, 84, 14)}${lights(swB.x - 32, swB.y - 7, 9, 8)}
    ${pc(770)}${pc(870)}${pc(1030)}${pc(1110)}
    <rect width="${W}" height="${H}" fill="url(#bnFadeN)"/>
  </svg>`;
}

