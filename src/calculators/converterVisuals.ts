// Small pictures for the Unit Converter cards, in the night-sky style of the
// other tools' scenes: an S-meter for power, the split of accepted and
// reflected power for SWR, and a scale with markers for gain and decibels.

const W = 320;

/** A number to the given decimal places, with a true minus sign for negatives. */
const fmt = (v: number, digits = 1) =>
  `${v < 0 ? "−" : ""}${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

/** A ratio with sensible precision, like ×2.00, ×31.6 or ×1,000. */
const ratio = (r: number) => `×${r >= 100 ? Math.round(r).toLocaleString() : r >= 10 ? r.toFixed(1) : r >= 0.01 ? r.toFixed(2) : r.toExponential(1)}`;

/** A scale label in dB with a sign: −10, 0, +20. */
const signedDb = (v: number) => (v === 0 ? "0" : v > 0 ? `+${v}` : `−${-v}`);

/** The frame every picture shares: the night-sky background and corner brackets. */
function frame(h: number, label: string, body: string): string {
  const b = 12;
  const m = 6;
  return `
  <svg class="ss cv" viewBox="0 0 ${W} ${h}" role="img" aria-label="${label}">
    <rect width="${W}" height="${h}" rx="8" class="cv-bg"/>
    ${body}
    <path class="ss-bracket" d="M${m} ${m + b} V${m} H${m + b} M${W - m - b} ${m} H${W - m} V${m + b} M${W - m} ${h - m - b} V${h - m} H${W - m - b} M${m + b} ${h - m} H${m} V${h - m - b}"/>
  </svg>`;
}

/** An S-meter (VHF and up: S9 is −93 dBm, 6 dB per S-unit) with its needle at a power in dBm. */
export function sMeterVisual(dbm: number): string {
  const h = 112;
  const cx = W / 2;
  const cy = 150;
  const r = 118;
  // Position along the scale, 0 to 1: S1 to S9 fill the first 60%, +10 to +60 dB the rest.
  const pos = (d: number) => {
    const s = (d + 93) / 6 + 9;
    return s <= 9 ? (Math.max(1, s) - 1) / 8 * 0.6 : 0.6 + Math.min(1, (d + 93) / 60) * 0.4;
  };
  // A point on the arc at a scale position and a distance from the pivot.
  const at = (p: number, d: number) => {
    const a = ((150 - p * 120) * Math.PI) / 180;
    return [cx + d * Math.cos(a), cy - d * Math.sin(a)].map((n) => n.toFixed(1));
  };
  let ticks = "";
  for (let s = 1; s <= 9; s++) {
    const p = ((s - 1) / 8) * 0.6;
    const [x1, y1] = at(p, r);
    const [x2, y2] = at(p, r - (s % 2 ? 10 : 6));
    ticks += `<line class="cv-tick" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    if (s % 2) {
      const [tx, ty] = at(p, r + 9);
      ticks += `<text class="cv-num" x="${tx}" y="${ty}" text-anchor="middle">${s}</text>`;
    }
  }
  for (const plus of [20, 40, 60]) {
    const p = 0.6 + (plus / 60) * 0.4;
    const [x1, y1] = at(p, r);
    const [x2, y2] = at(p, r - 10);
    const [tx, ty] = at(p, r + 9);
    ticks += `<line class="cv-tick over" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/><text class="cv-num over" x="${tx}" y="${ty}" text-anchor="middle">+${plus}</text>`;
  }
  const [a0x, a0y] = at(0, r);
  const [a9x, a9y] = at(0.6, r);
  const [a1x, a1y] = at(1, r);
  const arcs = `<path class="cv-arc" d="M${a0x} ${a0y} A${r} ${r} 0 0 1 ${a9x} ${a9y}"/><path class="cv-arc over" d="M${a9x} ${a9y} A${r} ${r} 0 0 1 ${a1x} ${a1y}"/>`;
  const p = pos(dbm);
  const [nx, ny] = at(p, r - 4);
  const [bx, by] = at(p, 40);
  const s = (dbm + 93) / 6 + 9;
  const reading = s < 1 ? "Below S1" : s <= 9 ? `S${Math.floor(s)}` : dbm + 93 > 60 ? "Above S9+60" : `S9+${Math.round(dbm + 93)}`;
  return frame(
    h,
    `S-meter reading ${reading}`,
    `${arcs}${ticks}
    <line class="cv-needle" x1="${bx}" y1="${by}" x2="${nx}" y2="${ny}"/>
    <text class="ss-hud" x="16" y="22" font-size="10">S-METER · VHF</text>
    <text class="ss-big" x="${W - 16}" y="28" text-anchor="end" font-size="17">${reading}</text>`,
  );
}

/** The split of power accepted and reflected for a reflection coefficient |Γ|. */
export function mismatchVisual(gamma: number): string {
  const h = 84;
  const reflected = gamma * gamma;
  const swr = (1 + gamma) / (1 - gamma);
  const x0 = 16;
  const bw = W - 32;
  const accW = Math.max(0, (1 - reflected) * bw);
  const cls = swr <= 1.5 ? "good" : swr <= 3 ? "marginal" : "fail";
  return frame(
    h,
    `${fmt((1 - reflected) * 100)}% accepted, ${fmt(reflected * 100)}% reflected`,
    `<text class="ss-hud" x="${x0}" y="22" font-size="10">SWR</text>
    <text class="ss-big" x="${x0 + 30}" y="23" font-size="17">${Number.isFinite(swr) ? fmt(swr, 2) : "∞"}:1</text>
    <text class="cv-refl ${cls}" x="${W - 16}" y="22" text-anchor="end" font-size="10">${fmt(reflected * 100)}% REFLECTED</text>
    <rect class="cv-track" x="${x0}" y="38" width="${bw}" height="18" rx="3"/>
    <rect class="cv-accepted" x="${x0}" y="38" width="${Math.max(0, accW - 1).toFixed(1)}" height="18" rx="2"/>
    ${reflected > 0.001 ? `<rect class="cv-reflected ${cls}" x="${(x0 + accW + 1).toFixed(1)}" y="38" width="${Math.max(1.5, bw - accW - 1).toFixed(1)}" height="18" rx="2"/>` : ""}
    <text class="ss-hud" x="${x0}" y="72" font-size="9.5">ACCEPTED ${fmt((1 - reflected) * 100)}%</text>`,
  );
}

/** A scale from min to max dB with fixed markers and a pointer at the value. */
function scaleVisual(db: number, min: number, max: number, step: number, label: string, big: string, tickLabel: (v: number) => string, markers: [number, string, "start" | "end"][]): string {
  const h = 92;
  const x0 = 20;
  const x1 = W - 20;
  const y = 58;
  // The x position of a dB value on the scale, held to its ends.
  const xOf = (v: number) => x0 + ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * (x1 - x0);
  let ticks = "";
  for (let v = min; v <= max; v += step) {
    ticks += `<line class="cv-tick" x1="${xOf(v)}" y1="${y}" x2="${xOf(v)}" y2="${y + 6}"/><text class="cv-num" x="${xOf(v)}" y="${y + 18}" text-anchor="middle">${tickLabel(v)}</text>`;
  }
  const marks = markers
    .map(([v, name, anchor]) => `<line class="cv-mark" x1="${xOf(v)}" y1="${y - 14}" x2="${xOf(v)}" y2="${y}"/><text class="cv-mark-text" x="${xOf(v) + (anchor === "end" ? -2 : 2)}" y="${y - 17}" text-anchor="${anchor}">${name}</text>`)
    .join("");
  const px = xOf(db);
  const off = db < min || db > max;
  return frame(
    h,
    `${big}`,
    `<text class="ss-hud" x="16" y="22" font-size="10">${label}</text>
    <text class="ss-big" x="${W - 16}" y="26" text-anchor="end" font-size="17">${big}</text>
    <line class="cv-axis" x1="${x0}" y1="${y}" x2="${x1}" y2="${y}"/>
    <line class="cv-fill" x1="${xOf(Math.max(min, Math.min(0, max)))}" y1="${y}" x2="${px}" y2="${y}"/>
    ${ticks}${marks}
    <path class="cv-pointer${off ? " off" : ""}" d="M${px} ${y - 2} l-6 -10 h12 z"/>`,
  );
}

/** Antenna gain on a −10 to +30 dBi scale, marking isotropic and a dipole. */
export function gainVisual(dbi: number): string {
  return scaleVisual(dbi, -10, 30, 10, "POWER GAIN", ratio(10 ** (dbi / 10)), signedDb, [[0, "ISO", "end"], [2.15, "DIPOLE", "start"]]);
}

/** Decibels on a −30 to +30 dB scale, with the power ratio read out. */
export function decibelVisual(db: number): string {
  return scaleVisual(db, -30, 30, 10, "POWER RATIO", ratio(10 ** (db / 10)), signedDb, []);
}
