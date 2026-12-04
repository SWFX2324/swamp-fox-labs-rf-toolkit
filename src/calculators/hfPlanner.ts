// HF Planner: how an HF link between two places holds up through the day, by
// frequency, from the ITU's own prediction software (ITU-R P.533 with P.372
// noise, compiled to WebAssembly; lib/hf/). Works for NVIS nets a few tens of
// km apart and for long paths alike. The answer is a reliability: the share
// of days in the month the link meets the signal-to-noise ratio its mode needs.

import type { Calculator } from ".";
import { banner } from "./banner";
import { locateButton, locateMe } from "./locate";
import { getSettings } from "./settingsStore";
import { escapeHtml } from "../lib/html";
import { formatCoordinates, parseCoordinates } from "../lib/coords";
import { distanceBetweenM } from "../lib/geo";
import { loadPlan } from "../lib/plan";
import { fromMeters } from "../lib/units";
import { parseReport, runInput } from "../lib/hf/hfEngine";
import { DEFAULT_SSN, HF_MODES, type HfResult, NOISE_ENVIRONMENTS, type NoiseEnvironment, buildInput, hfQuality, readResult } from "../lib/hf/hfPlan";

const KEY = "rf-toolkit:hf";
const MAX_FREQS = 12;
/** Frequencies to scan when none are entered: the bands an HF net usually works in. */
const SCAN = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Ionosphere and noise data per month, as fetched: shown so the first download isn't a surprise. */
const MONTH_MB = 6.5;

interface State {
  a: string;
  b: string;
  month: string;
  ssn: string;
  power: string;
  mode: string;
  noise: string;
  freqs: string;
  gainA: string;
  gainB: string;
}

function load(): State {
  const blank: State = { a: "", b: "", month: String(new Date().getMonth() + 1), ssn: "", power: "", mode: "ssb", noise: "RURAL", freqs: "", gainA: "", gainB: "" };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<State>;
    const out = { ...blank };
    for (const k of Object.keys(blank) as (keyof State)[]) if (typeof raw[k] === "string") out[k] = raw[k]!.slice(0, 80);
    return out;
  } catch {
    return blank;
  }
}

const num = (v: string) => {
  const x = Number.parseFloat(v);
  return Number.isFinite(x) ? x : undefined;
};
const mhz = (f: number) => (Number.isInteger(f) ? String(f) : f.toFixed(f >= 10 ? 1 : 2).replace(/0$/, ""));
const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;
const QUALITY = { good: "Good", marginal: "Marginal", poor: "Poor" } as const;

/** The hours in this device's local time, midnight first, each with its local hour. */
function localOrder(result: HfResult, month: number) {
  const year = new Date().getFullYear();
  return result.hours
    .map((h) => ({ local: new Date(Date.UTC(year, month - 1, 15, h.utcHour, 30)).getHours(), h }))
    .sort((x, y) => x.local - y.local);
}

/** The operational MUF through the day, with the frequencies checked drawn across. */
function mufChart(rows: ReturnType<typeof localOrder>, freqs: number[], W: number): string {
  const H = W < 500 ? 200 : 240;
  const L = 40;
  const R = 56;
  const T = 24;
  const B = 28;
  const top = Math.max(8, Math.ceil(Math.max(...rows.map((r) => r.h.opMuf), ...freqs) + 1));
  const x = (hour: number) => L + (hour / 24) * (W - L - R);
  const y = (f: number) => T + (1 - Math.min(f, top) / top) * (H - T - B);
  const step = top > 20 ? 5 : 2;
  const line = rows.map((r, i) => `${i ? "L" : "M"}${x(r.local + 0.5).toFixed(1)} ${y(r.h.opMuf).toFixed(1)}`).join("");
  return `
    <svg class="hf-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Operational MUF through the day">
      ${Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).map((f) => `<line class="hf-grid" x1="${L}" x2="${W - R}" y1="${y(f)}" y2="${y(f)}"/><text class="hf-axis" x="${L - 6}" y="${y(f) + 4}" text-anchor="end">${f}</text>`).join("")}
      ${[0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<text class="hf-axis" x="${x(h)}" y="${H - 8}" text-anchor="middle">${hh(h).slice(0, 2)}</text>`).join("")}
      <text class="hf-axis" x="${L - 6}" y="${T - 12}" text-anchor="end">MHz</text>
      <path class="hf-below" d="${line}L${x(rows[rows.length - 1].local + 0.5)} ${y(0)}L${x(rows[0].local + 0.5)} ${y(0)}Z"/>
      ${freqs.map((f) => `<line class="hf-freq" x1="${L}" x2="${W - R}" y1="${y(f)}" y2="${y(f)}"/><text class="hf-flabel" x="${W - R + 6}" y="${y(f) + 4}">${mhz(f)}</text>`).join("")}
      <path class="hf-muf" d="${line}"/>
    </svg>`;
}

export const hfPlannerCalculator: Calculator = {
  id: "hf",
  aliases: ["nvis"],
  title: "HF Planner",
  shortTitle: "HF",
  render() {
    const page = document.createElement("div");
    page.className = "ipn-page hf-page";
    const state = load();
    const hu = getSettings().heightUnit === "m" ? "m" : "ft";
    const du = getSettings().distanceUnit === "km" ? "km" : "mi";
    const save = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
      } catch {
        // Works without remembering.
      }
    };
    const plan = loadPlan(localStorage);
    const siteSelect = (which: "a" | "b") =>
      plan.sites.length
        ? `<select data-site="${which}" aria-label="Station ${which.toUpperCase()} from the Net Planner"><option value="">From the Net Planner</option>${plan.sites.map((s, i) => `<option value="${s.id}">${escapeHtml(s.name || `Site ${i + 1}`)}</option>`).join("")}</select>`
        : "";
    page.innerHTML = `
      ${banner("HF Planner", "")}
      <section class="card">
        <div class="fields hf-fields">
          <label class="wide">Station A<span class="input-unit"><input name="a" type="text" autocomplete="off" spellcheck="false" placeholder="35.60, -82.55 or MGRS" />${locateButton('data-locate="a"')}</span>${siteSelect("a")}</label>
          <label class="wide">Station B<span class="input-unit"><input name="b" type="text" autocomplete="off" spellcheck="false" placeholder="34.80, -82.40 or MGRS" />${locateButton('data-locate="b"')}</span>${siteSelect("b")}</label>
          <label>Month<select name="month">${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("")}</select></label>
          <label>Sunspot number (R12)<input name="ssn" type="number" inputmode="numeric" min="1" max="311" step="1" placeholder="${DEFAULT_SSN}" /></label>
          <label>Power<span class="input-unit"><input name="power" type="number" inputmode="decimal" min="1" step="any" placeholder="20" /><span class="unit">W</span></span></label>
          <label>Mode<select name="mode">${HF_MODES.map((m) => `<option value="${m.id}">${m.name}</option>`).join("")}</select></label>
          <label>Noise where you receive<select name="noise">${NOISE_ENVIRONMENTS.map((n) => `<option value="${n.id}">${n.name}</option>`).join("")}</select></label>
          <label>Antenna gain, A<span class="input-unit"><input name="gainA" type="number" inputmode="decimal" step="any" placeholder="0" /><span class="unit">dBi</span></span></label>
          <label>Antenna gain, B<span class="input-unit"><input name="gainB" type="number" inputmode="decimal" step="any" placeholder="0" /><span class="unit">dBi</span></span></label>
          <label class="wide">Frequencies<span class="input-unit"><input name="freqs" type="text" inputmode="decimal" autocomplete="off" placeholder="Blank to scan 2–16 MHz" /><span class="unit">MHz</span></span></label>
        </div>
        <div class="run-row"><button type="button" data-action="run">Predict</button></div>
        <p class="note" data-out="status" role="status"></p>
      </section>
      <div data-out="results"></div>`;
    const field = (name: keyof State) => page.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)!;
    for (const k of Object.keys(state) as (keyof State)[]) field(k).value = state[k];
    const out = (name: string) => page.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
    const status = (t: string) => {
      out("status").textContent = t;
    };
    const fetchedMonths = new Set<number>();
    let running = 0;
    let last: { result: HfResult; freqs: number[]; month: number; typed: boolean } | undefined;
    // What the readout reads from: the hours on screen and each hour's best frequency.
    let view: { rows: ReturnType<typeof localOrder>; best: (HfResult["hours"][number]["cells"][number] | undefined)[] } | undefined;

    const run = async () => {
      const a = parseCoordinates(state.a);
      const b = parseCoordinates(state.b);
      if (!a || !b) return status(`Enter ${!a ? "station A" : "station B"}'s location: decimal degrees like 35.60, -82.55, or MGRS.`);
      if (distanceBetweenM(a, b) < 1000) return status("Put the two stations at least 1 km apart.");
      const month = Number(state.month) || new Date().getMonth() + 1;
      const ssn = num(state.ssn) ?? DEFAULT_SSN;
      if (ssn < 1 || ssn > 311) return status("The sunspot number runs from 1 to 311.");
      const powerW = num(state.power) ?? 20;
      if (!(powerW > 0)) return status("Enter the transmit power.");
      const typed = state.freqs.split(/[\s,;]+/).map(Number.parseFloat).filter((f) => Number.isFinite(f) && f > 0);
      const bad = typed.find((f) => f < 2 || f > 30);
      if (bad !== undefined) return status(`${bad} MHz is outside 2 to 30 MHz, the range the prediction covers.`);
      const freqs = (typed.length ? [...new Set(typed)].sort((x, y) => x - y) : SCAN).slice(0, MAX_FREQS);
      const mode = HF_MODES.find((m) => m.id === state.mode) ?? HF_MODES[0];
      const input = buildInput({ tx: a, rx: b, year: new Date().getFullYear(), month, ssn, powerW, freqsMHz: freqs, mode, noise: state.noise as NoiseEnvironment, txGainDbi: num(state.gainA) ?? 0, rxGainDbi: num(state.gainB) ?? 0, reliabilityPct: 90 });
      const id = ++running;
      status(fetchedMonths.has(month) ? "Working it out…" : `Loading ${MONTHS[month - 1]}'s ionosphere data (about ${MONTH_MB} MB, once; kept for offline use)…`);
      try {
        const { report } = await runInput(input, [month]);
        if (id !== running) return;
        fetchedMonths.add(month);
        last = { result: readResult(parseReport(report), freqs), freqs, month, typed: typed.length > 0 };
        status("");
        render();
      } catch (e) {
        if (id !== running) return;
        status(navigator.onLine ? `The prediction didn't run: ${(e as Error).message}` : `No connection, and ${MONTHS[month - 1]}'s data isn't saved yet.`);
      }
    };

    const render = () => {
      const res = out("results");
      if (!last) {
        res.innerHTML = "";
        return;
      }
      const { result, freqs, month, typed } = last;
      const rows = localOrder(result, month);
      const tz = -new Date().getTimezoneOffset() / 60;
      const tzText = `UTC${tz === 0 ? "" : tz > 0 ? `+${tz}` : `−${-tz}`}`;
      const dist = fromMeters(result.distanceKm * 1000, du);
      // Best frequency each hour: the most reliable one.
      const best = rows.map((r) => r.h.cells.reduce((p, c) => (c.bcr > p.bcr ? c : p), r.h.cells[0]));
      const goodHours = best.filter((c) => c && hfQuality(c.bcr) === "good").length;
      const W = Math.round(Math.max(300, Math.min(1000, page.clientWidth - 36)));
      res.innerHTML = `
        <section class="card">
          <div class="hf-head">
            <div><span class="hf-label">Path</span><b>${dist < 10 ? dist.toFixed(1) : Math.round(dist)} ${du}</b></div>
            <div><span class="hf-label">Hours with a good frequency</span><b>${goodHours} of 24</b></div>
          </div>
          <h2 class="ipn-h">Best frequency by hour</h2>
          <div class="hf-best">${rows.map((r, i) => {
            const c = best[i];
            const q = c ? hfQuality(c.bcr) : "poor";
            return `<button type="button" class="hf-b hf-${q}" data-i="${i}" title="${hh(r.local)}: ${c ? `${mhz(c.freqMHz)} MHz, ${Math.round(c.bcr)}%` : "none"}"><i>${hh(r.local).slice(0, 2)}</i><b>${c ? mhz(c.freqMHz) : "–"}</b><span>${c ? Math.round(c.bcr) : 0}%</span></button>`;
          }).join("")}</div>
          <h2 class="ipn-h">Reliability by frequency</h2>
          <div class="hf-grid-wrap">
            <div class="hf-times" aria-hidden="true"><span></span>${[0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<i style="grid-column:${h + 2} / span 3">${hh(h).slice(0, 2)}</i>`).join("")}</div>
            ${freqs.map((f, fi) => `<div class="hf-row"><b class="mono">${mhz(f)}</b>${rows.map((r, i) => {
              const c = r.h.cells[fi];
              return `<i class="hf-${c ? hfQuality(c.bcr) : "poor"}" data-i="${i}" data-f="${fi}" title="${hh(r.local)}, ${mhz(f)} MHz: ${c ? Math.round(c.bcr) : 0}%"></i>`;
            }).join("")}</div>`).join("")}
          </div>
          <p class="hf-readout" data-out="readout"></p>
          <div class="hf-key"><span><i class="hf-good"></i>Good: 90% of days or more</span><span><i class="hf-marginal"></i>Marginal: 50 to 90%</span><span><i class="hf-poor"></i>Poor</span><span>Hours in this device's time (${tzText})</span></div>
        </section>
        <section class="card">
          <h2 class="ipn-h">Highest usable frequency (operational MUF)</h2>
          ${mufChart(rows, typed ? freqs : [], W)}
        </section>
        <section class="card">
          <h2 class="ipn-h">Antenna: horizontal dipole</h2>
          <table class="ledger ipn-cables"><thead><tr><th>Frequency</th><th>Length, end to end</th><th>Height</th></tr></thead>
          <tbody>${[...new Set(best.filter((c) => c && c.bcr >= 50).map((c) => c.freqMHz))].sort((p, q) => p - q).map((f) => {
            const wl = 299.79 / f;
            // Short paths need the signal near straight up (NVIS: low); long paths want lower angles (higher up).
            const [lo, hi] = result.distanceKm < 500 ? [0.1, 0.25] : [0.4, 0.6];
            return `<tr><td class="mono">${mhz(f)} MHz</td><td class="mono">${Math.round(fromMeters((wl / 2) * 0.95, hu))} ${hu}</td><td class="mono">${Math.round(fromMeters(wl * lo, hu))}–${Math.round(fromMeters(wl * hi, hu))} ${hu}</td></tr>`;
          }).join("") || '<tr><td colspan="3">No frequency reaches 50% in any hour.</td></tr>'}</tbody></table>
        </section>
        <p class="note hf-credit">Predictions from ITU-R P.533-14 and P.372, run with the ITU's own software. Antennas count as isotropic plus the gains entered.</p>`;
      view = { rows, best };
      const noon = rows.findIndex((r) => r.local === 12);
      if (noon >= 0) show(noon);
    };

    // Hover or tap an hour or a cell to read it.
    const show = (i: number, fi?: number) => {
      const r = view?.rows[i];
      const c = r && (fi === undefined ? view!.best[i] : r.h.cells[fi]);
      const readout = page.querySelector<HTMLElement>('[data-out="readout"]');
      if (!r || !c || !readout) return;
      readout.textContent = `${hh(r.local)}, ${mhz(c.freqMHz)} MHz: works on ${Math.round(c.bcr)}% of days (${QUALITY[hfQuality(c.bcr)].toLowerCase()}) · median SNR ${Math.round(c.snr)} dB · MUF ${r.h.opMuf.toFixed(1)} MHz`;
    };
    for (const type of ["pointerover", "click"]) {
      out("results").addEventListener(type, (e) => {
        const t = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
        if (t) show(Number(t.dataset.i), t.dataset.f === undefined ? undefined : Number(t.dataset.f));
      });
    }

    page.addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement;
      if (!el.name || !(el.name in state)) return;
      state[el.name as keyof State] = el.value.slice(0, 80);
      save();
    });
    page.addEventListener("change", (e) => {
      const sel = e.target as HTMLSelectElement;
      const which = sel.dataset.site as "a" | "b" | undefined;
      if (!which) return;
      const s = plan.sites.find((x) => x.id === sel.value);
      sel.value = "";
      if (!s) return;
      state[which] = formatCoordinates(s);
      field(which).value = state[which];
      save();
    });
    for (const b of page.querySelectorAll<HTMLButtonElement>("[data-locate]")) {
      b.addEventListener("click", () =>
        locateMe(status, (p) => {
          const which = b.dataset.locate as "a" | "b";
          state[which] = formatCoordinates(p);
          field(which).value = state[which];
          save();
          status("");
        }),
      );
    }
    page.querySelector('[data-action="run"]')!.addEventListener("click", () => void run());
    let resized: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      if (!page.isConnected) return window.removeEventListener("resize", onResize);
      clearTimeout(resized);
      resized = setTimeout(render, 150);
    };
    window.addEventListener("resize", onResize);
    // First visit: start from the Net Planner's first two sites.
    if (!state.a && !state.b && plan.sites.length >= 2) {
      state.a = formatCoordinates(plan.sites[0]);
      state.b = formatCoordinates(plan.sites[1]);
      field("a").value = state.a;
      field("b").value = state.b;
    }
    return page;
  },
};
