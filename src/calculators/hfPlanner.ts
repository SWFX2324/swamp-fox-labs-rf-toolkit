// HF Planner: an HF link between two stations on the map, worked out by the
// ITU's own prediction software (ITU-R P.533 with P.372 noise, compiled to
// WebAssembly; lib/hf/). Laid out like the Link Analysis: stations and radio on
// the left, the path on the map, the results on the right.
//
// Like the Link Analysis, the link is worked out both ways (each station's
// power, antenna and noise) and the weaker way rates it. The answer is a
// reliability: the share of days in the month the link meets the
// signal-to-noise ratio its mode needs, hour by hour and frequency by frequency.

import * as L from "leaflet";
import type { Calculator } from ".";
import { DATA_ATTRIBUTION, type ClearControl, addClearControl, createMap, showDefaultView } from "./mapKit";
import { PANE_ICONS, pane, setupMapFirst, sideToggles } from "./mapFirst";
import { radioMarker } from "./radioIcon";
import { locateButton, locateMe } from "./locate";
import { cssColor } from "./theme";
import { getSettings } from "./settingsStore";
import { escapeHtml } from "../lib/html";
import { formatCoordinates, parseCoordinates } from "../lib/coords";
import { type LatLon, distanceBetweenM, samplePath } from "../lib/geo";
import { loadPlan } from "../lib/plan";
import { fromMeters } from "../lib/units";
import { rfIcon } from "../ui/rfIcons";
import { parseReport, runInput } from "../lib/hf/hfEngine";
import { DEFAULT_SSN, HF_MODES, type HfCell, type HfResult, NOISE_ENVIRONMENTS, type NoiseEnvironment, buildInput, hfQuality, readResult } from "../lib/hf/hfPlan";

const KEY = "rf-toolkit:hf";
const PANES_KEY = "rf-toolkit:hf-panes";
const SIDES_KEY = "rf-toolkit:hf-sides";
const MAX_FREQS = 12;
/** Frequencies to scan when none are entered: the bands an HF net usually works in. */
const SCAN = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Ionosphere and noise data per month, as fetched: shown so the first download isn't a surprise. */
const MONTH_MB = 6.5;

type Side = "a" | "b";

interface State {
  a?: LatLon;
  b?: LatLon;
  fields: Record<string, string>;
}

const FIELDS: Record<string, string> = {
  aName: "",
  bName: "",
  aPower: "",
  bPower: "",
  aGain: "",
  bGain: "",
  aNoise: "RURAL",
  bNoise: "RURAL",
  mode: "ssb",
  freqs: "",
  month: String(new Date().getMonth() + 1),
  ssn: "",
};

const okPoint = (p: unknown): p is LatLon => {
  const o = p as LatLon;
  return !!o && Number.isFinite(o.lat) && Number.isFinite(o.lon) && Math.abs(o.lat) <= 90 && Math.abs(o.lon) <= 180;
};

function load(): State {
  const fields = { ...FIELDS };
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // Start fresh.
  }
  const f = (raw.fields ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(FIELDS)) if (typeof f[k] === "string") fields[k] = (f[k] as string).slice(0, 80);
  // The first version kept text locations and one value for both ends.
  const old = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  const a = okPoint(raw.a) ? raw.a : parseCoordinates(old("a"));
  const b = okPoint(raw.b) ? raw.b : parseCoordinates(old("b"));
  if (old("power")) fields.aPower = fields.bPower = old("power").slice(0, 12);
  if (old("gainA")) fields.aGain = old("gainA").slice(0, 12);
  if (old("gainB")) fields.bGain = old("gainB").slice(0, 12);
  if (old("noise")) fields.aNoise = fields.bNoise = old("noise");
  for (const k of ["mode", "freqs", "month", "ssn"]) if (old(k)) fields[k] = old(k).slice(0, 80);
  return { a: a ? { lat: a.lat, lon: a.lon } : undefined, b: b ? { lat: b.lat, lon: b.lon } : undefined, fields };
}

const num = (v: string) => {
  const x = Number.parseFloat(v);
  return Number.isFinite(x) ? x : undefined;
};
const mhz = (f: number) => (Number.isInteger(f) ? String(f) : f.toFixed(f >= 10 ? 1 : 2).replace(/0$/, ""));
const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;
const QUALITY = { good: "Good", marginal: "Marginal", poor: "Poor" } as const;

/** One hour of the two-way result: each frequency rated by the weaker way. */
interface Hour {
  local: number;
  opMuf: number;
  cells: (HfCell & { ab: number; ba: number })[];
}

const numField = (name: string, label: string, unit: string, attrs = "") =>
  `<label>${label}<span class="input-unit"><input name="${name}" type="number" inputmode="decimal" step="any" ${attrs} /><span class="unit">${unit}</span></span></label>`;

const stationPane = (s: Side) => {
  const up = s.toUpperCase();
  return pane(s, s === "a" ? "tx" : "rx", `Station ${up}`, `
    <div class="fields">
      <label class="wide">Name<input name="${s}Name" type="text" maxlength="40" autocomplete="off" placeholder="Station ${up}" /></label>
      <label class="wide">Location<span class="input-unit"><input data-loc="${s}" type="text" autocomplete="off" spellcheck="false" placeholder="Tap the map, or 35.60, -82.55" />${locateButton(`data-locate="${s}"`)}</span></label>
      <label class="wide" data-plan-wrap="${s}" hidden>From the Net Planner<select data-site="${s}"></select></label>
      ${numField(`${s}Power`, "Power", "W", 'min="0" placeholder="20"')}
      ${numField(`${s}Gain`, "Antenna gain", "dBi", 'placeholder="0"')}
      <label class="wide">Noise here<select name="${s}Noise">${NOISE_ENVIRONMENTS.map((n) => `<option value="${n.id}">${n.name}</option>`).join("")}</select></label>
    </div>
    <div class="cotm-tools"><button type="button" class="secondary" data-place="${s}">${rfIcon("pin")}<span>Place on map</span></button></div>`);
};

const template = `
  <div class="lb-shell floating">
  ${sideToggles("HF prediction")}
  <div class="lb-left">
    ${stationPane("a")}
    ${stationPane("b")}
    ${pane("radio", "radio", "Radio", `
      <div class="fields">
        <label class="wide">Mode<select name="mode">${HF_MODES.map((m) => `<option value="${m.id}">${m.name}</option>`).join("")}</select></label>
        <label class="wide">Frequencies<span class="input-unit"><input name="freqs" type="text" inputmode="decimal" autocomplete="off" placeholder="Blank to scan 2–16 MHz" /><span class="unit">MHz</span></span></label>
      </div>`)}
    ${pane("conditions", "weather", "Conditions", `
      <div class="fields">
        <label>Month<select name="month">${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("")}</select></label>
        <label>Sunspot number (R12)<input name="ssn" type="number" inputmode="numeric" min="1" max="311" step="1" placeholder="${DEFAULT_SSN}" /></label>
      </div>`)}
  </div>

  <div class="lb-map">
    <div class="map hf-map" data-out="map"></div>
    <p class="map-status" data-out="hint"></p>
  </div>

  <aside class="results lb-right">
    <section class="card">
      <div class="card-head"><h2 class="with-icon">${PANE_ICONS.pattern}HF prediction</h2></div>
      <p class="note" data-out="status" role="status"></p>
      <div data-out="summary"></div>
    </section>
    <div data-out="more"></div>
  </aside>
  </div>
`;

export const hfPlannerCalculator: Calculator = {
  id: "hf",
  aliases: ["nvis"],
  title: "HF Planner",
  shortTitle: "HF",
  render() {
    const form = document.createElement("form");
    form.className = "calculator hf-page map-first";
    form.innerHTML = template;
    form.addEventListener("submit", (e) => e.preventDefault());
    const out = (name: string) => form.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
    const settings = getSettings();
    const hu = settings.heightUnit === "m" ? "m" : "ft";
    const du = settings.distanceUnit === "km" ? "km" : "mi";
    const state = load();
    let map: L.Map | undefined;
    let layers: L.LayerGroup | undefined;
    let clearControl: ClearControl | undefined;
    let placing: Side | "" = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = 0;
    const fetchedMonths = new Set<number>();
    // The last results, and the hour picked to show on the map.
    let result: { hours: Hour[]; distanceKm: number; freqs: number[]; typed: boolean; month: number } | undefined;
    let hourIndex = Math.max(0, new Date().getHours());

    const save = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
      } catch {
        // Works without remembering.
      }
    };
    const hint = (t: string) => {
      out("hint").textContent = t;
    };
    const status = (t: string) => {
      out("status").textContent = t;
    };
    const nameOf = (s: Side) => state.fields[`${s}Name`].trim() || `Station ${s.toUpperCase()}`;

    // ---- Fields ----
    for (const [k, v] of Object.entries(state.fields)) field(k).value = v;
    const showLocations = () => {
      for (const s of ["a", "b"] as const) {
        const box = form.querySelector<HTMLInputElement>(`[data-loc="${s}"]`)!;
        if (document.activeElement !== box) box.value = state[s] ? formatCoordinates(state[s]!) : "";
      }
    };
    const plan = loadPlan(localStorage);
    for (const s of ["a", "b"] as const) {
      const sel = form.querySelector<HTMLSelectElement>(`[data-site="${s}"]`)!;
      sel.innerHTML = `<option value="">Pick a site</option>${plan.sites.map((x, i) => `<option value="${x.id}">${escapeHtml(x.name || `Site ${i + 1}`)}</option>`).join("")}`;
      form.querySelector<HTMLElement>(`[data-plan-wrap="${s}"]`)!.hidden = !plan.sites.length;
    }

    // ---- Map ----
    const qualityColor = (q: string) => `rgb(${cssColor(q === "good" ? "--good" : q === "marginal" ? "--warning" : "--critical").join(",")})`;
    const bestOf = (h: Hour) => h.cells.reduce<Hour["cells"][number] | undefined>((p, c) => (!p || c.bcr > p.bcr ? c : p), undefined);
    const drawMap = () => {
      if (!map) return;
      layers?.remove();
      layers = L.layerGroup().addTo(map);
      clearControl?.setVisible(!!(state.a || state.b));
      if (state.a && state.b) {
        // The great-circle path, colored by the best frequency at the hour picked.
        const pts = samplePath(state.a, state.b, 96).map((p) => [p.lat, p.lon] as [number, number]);
        const h = result?.hours[hourIndex];
        const best = h ? bestOf(h) : undefined;
        const q = best ? hfQuality(best.bcr) : "";
        const line = L.polyline(pts, {
          color: q ? qualityColor(q) : `rgb(${cssColor("--accent").join(",")})`,
          weight: q === "poor" ? 4 : 5,
          opacity: 0.95,
          dashArray: q === "poor" ? "2 8" : q === "marginal" ? "10 6" : undefined,
          lineCap: "round",
        }).addTo(layers);
        const dist = fromMeters(distanceBetweenM(state.a, state.b), du);
        line.bindTooltip(`${escapeHtml(nameOf("a"))} to ${escapeHtml(nameOf("b"))}<br>${dist < 10 ? dist.toFixed(1) : Math.round(dist)} ${du}${h && best ? `<br>${hh(h.local)}: ${mhz(best.freqMHz)} MHz, ${Math.round(best.bcr)}% of days` : ""}`, { sticky: true });
      }
      for (const s of ["a", "b"] as const) {
        const p = state[s];
        if (!p) continue;
        const m = L.marker([p.lat, p.lon], { icon: radioMarker(s.toUpperCase()), draggable: true }).addTo(layers);
        m.bindTooltip(escapeHtml(nameOf(s)), { direction: "top", offset: [0, -30] });
        m.on("dragend", () => {
          state[s] = { lat: m.getLatLng().lat, lon: m.getLatLng().lng };
          changed();
        });
      }
    };
    const fitAll = (m: L.Map) => {
      const pts = [state.a, state.b].filter((p): p is LatLon => !!p);
      if (pts.length === 2) m.fitBounds(L.latLngBounds(samplePath(pts[0], pts[1], 32).map((p) => [p.lat, p.lon] as [number, number])), { padding: [50, 50], maxZoom: 10 });
      else if (pts.length === 1) m.setView([pts[0].lat, pts[0].lon], 8);
      else showDefaultView(m);
    };
    const setPlacing = (s: Side | "") => {
      placing = placing === s ? "" : s;
      for (const b of form.querySelectorAll<HTMLButtonElement>("[data-place]")) b.setAttribute("aria-pressed", String(b.dataset.place === placing));
      out("map").classList.toggle("placing", !!placing);
      hint(placing ? `Tap the map to place ${nameOf(placing)}.` : !state.a ? "Tap the map to place station A." : !state.b ? "Tap the map to place station B." : "");
    };
    const initMap = () => {
      if (map || !form.isConnected) return;
      map = createMap(out("map"), fitAll, { taskbar: true });
      map.attributionControl.addAttribution(DATA_ATTRIBUTION);
      clearControl = addClearControl(map, "the stations", () => {
        state.a = state.b = undefined;
        result = undefined;
        changed();
        setPlacing("");
      });
      map.on("click", (e: L.LeafletMouseEvent) => {
        // A tap places the station being placed, or else the first one missing.
        const s: Side | undefined = placing || (!state.a ? "a" : !state.b ? "b" : undefined);
        if (!s) return;
        state[s] = { lat: e.latlng.lat, lon: e.latlng.lng };
        placing = "";
        changed();
        setPlacing("");
      });
      fitAll(map);
      drawMap();
      setPlacing("");
    };
    const waitForPage = () => (form.isConnected ? initMap() : setTimeout(waitForPage, 50));
    waitForPage();

    // ---- Prediction ----
    /** Both ways together, in this device's local hours from midnight: each frequency rated by the weaker way. */
    const combine = (ab: HfResult, ba: HfResult, month: number): Hour[] => {
      const year = new Date().getFullYear();
      return ab.hours
        .map((h, i) => ({
          local: new Date(Date.UTC(year, month - 1, 15, h.utcHour, 30)).getHours(),
          opMuf: Math.min(h.opMuf, ba.hours[i].opMuf),
          cells: h.cells.map((c, k) => {
            const r = ba.hours[i].cells[k];
            const weak = r && r.bcr < c.bcr ? r : c;
            return { ...weak, freqMHz: c.freqMHz, ab: c.bcr, ba: r?.bcr ?? c.bcr };
          }),
        }))
        .sort((x, y) => x.local - y.local);
    };

    const predict = async () => {
      const a = state.a;
      const b = state.b;
      if (!a || !b) {
        result = undefined;
        renderResults();
        return status(!a && !b ? "Place both stations on the map." : `Place ${!a ? "station A" : "station B"} on the map.`);
      }
      if (distanceBetweenM(a, b) < 1000) return status("Put the two stations at least 1 km apart.");
      const f = state.fields;
      const month = Number(f.month) || new Date().getMonth() + 1;
      const ssn = num(f.ssn) ?? DEFAULT_SSN;
      if (ssn < 1 || ssn > 311) return status("The sunspot number runs from 1 to 311.");
      const typed = f.freqs.split(/[\s,;]+/).map(Number.parseFloat).filter((x) => Number.isFinite(x) && x > 0);
      const bad = typed.find((x) => x < 2 || x > 30);
      if (bad !== undefined) return status(`${bad} MHz is outside 2 to 30 MHz, the range the prediction covers.`);
      const freqs = (typed.length ? [...new Set(typed)].sort((x, y) => x - y) : SCAN).slice(0, MAX_FREQS);
      const mode = HF_MODES.find((m) => m.id === f.mode) ?? HF_MODES[0];
      const way = (tx: Side, rx: Side, from: LatLon, to: LatLon) =>
        buildInput({ tx: from, rx: to, year: new Date().getFullYear(), month, ssn, powerW: num(f[`${tx}Power`]) ?? 20, freqsMHz: freqs, mode, noise: f[`${rx}Noise`] as NoiseEnvironment, txGainDbi: num(f[`${tx}Gain`]) ?? 0, rxGainDbi: num(f[`${rx}Gain`]) ?? 0, reliabilityPct: 90 });
      const id = ++running;
      status(fetchedMonths.has(month) ? "Working it out…" : `Loading ${MONTHS[month - 1]}'s ionosphere data (about ${MONTH_MB} MB, once; kept for offline use)…`);
      try {
        const ab = readResult(parseReport((await runInput(way("a", "b", a, b), [month])).report), freqs);
        if (id !== running) return;
        const ba = readResult(parseReport((await runInput(way("b", "a", b, a), [month])).report), freqs);
        if (id !== running) return;
        fetchedMonths.add(month);
        result = { hours: combine(ab, ba, month), distanceKm: ab.distanceKm, freqs, typed: typed.length > 0, month };
        status("");
        renderResults();
      } catch (e) {
        if (id !== running) return;
        status(navigator.onLine ? `The prediction didn't run: ${(e as Error).message}` : `No connection, and ${MONTHS[month - 1]}'s data isn't saved yet.`);
      }
    };

    // ---- Results ----
    const renderResults = () => {
      if (!result) {
        out("summary").innerHTML = "";
        out("more").innerHTML = "";
        drawMap();
        return;
      }
      const { hours, freqs, distanceKm, typed } = result;
      const tz = -new Date().getTimezoneOffset() / 60;
      const tzText = `UTC${tz === 0 ? "" : tz > 0 ? `+${tz}` : `−${-tz}`}`;
      const dist = fromMeters(distanceKm * 1000, du);
      const best = hours.map(bestOf);
      const goodHours = best.filter((c) => c && hfQuality(c.bcr) === "good").length;
      out("summary").innerHTML = `
        <div class="hf-head">
          <div><span class="hf-label">Path</span><b>${dist < 10 ? dist.toFixed(1) : Math.round(dist)} ${du}</b></div>
          <div><span class="hf-label">Hours with a good frequency</span><b>${goodHours} of 24</b></div>
        </div>
        <div class="hf-hour">
          <input type="range" data-out="slider" min="0" max="23" step="1" aria-label="Hour of the day" />
          <p class="hf-now" data-out="now"></p>
        </div>
        <h3 class="hf-sub">Best frequency by hour</h3>
        <div class="hf-best">${hours.map((h, i) => {
          const c = best[i];
          const q = c ? hfQuality(c.bcr) : "poor";
          return `<button type="button" class="hf-b hf-${q}" data-i="${i}" aria-label="${hh(h.local)}: ${c ? `${mhz(c.freqMHz)} MHz, ${Math.round(c.bcr)}%` : "none"}"><i>${hh(h.local).slice(0, 2)}</i><b>${c ? mhz(c.freqMHz) : "–"}</b><span>${c ? Math.round(c.bcr) : 0}%</span></button>`;
        }).join("")}</div>
        <h3 class="hf-sub">Reliability by frequency</h3>
        <div class="hf-times" aria-hidden="true"><span></span>${[0, 6, 12, 18].map((h) => `<i style="grid-column:${h + 2} / span 6">${hh(h).slice(0, 2)}</i>`).join("")}</div>
        ${freqs.map((f, fi) => `<div class="hf-row"><b class="mono">${mhz(f)}</b>${hours.map((h, i) => {
          const c = h.cells[fi];
          return `<i class="hf-${c ? hfQuality(c.bcr) : "poor"}" data-i="${i}" data-f="${fi}"></i>`;
        }).join("")}</div>`).join("")}
        <p class="hf-readout" data-out="readout"></p>
        <div class="hf-key"><span><i class="hf-good"></i>Good: 90% of days+</span><span><i class="hf-marginal"></i>Marginal: 50–90%</span><span><i class="hf-poor"></i>Poor</span><span>Device time (${tzText})</span></div>`;
      const W = Math.round(Math.max(280, (form.querySelector(".lb-right")?.clientWidth ?? 360) - 34));
      const antennaFreqs = [...new Set(best.filter((c) => c && c.bcr >= 50).map((c) => c!.freqMHz))].sort((p, q) => p - q);
      out("more").innerHTML = `
        <section class="card">
          <h2 class="ipn-h">Highest usable frequency</h2>
          ${mufChart(hours, typed ? freqs : [], W)}
        </section>
        <section class="card">
          <h2 class="ipn-h">Antenna: horizontal dipole</h2>
          <table class="ledger ipn-cables"><thead><tr><th>Frequency</th><th>Length</th><th>Height</th></tr></thead>
          <tbody>${antennaFreqs.map((f) => {
            const wl = 299.79 / f;
            // Short paths need the signal near straight up (NVIS: low); long paths want lower angles (higher up).
            const [lo, hi] = distanceKm < 500 ? [0.1, 0.25] : [0.4, 0.6];
            return `<tr><td class="mono">${mhz(f)} MHz</td><td class="mono">${Math.round(fromMeters((wl / 2) * 0.95, hu))} ${hu}</td><td class="mono">${Math.round(fromMeters(wl * lo, hu))}–${Math.round(fromMeters(wl * hi, hu))} ${hu}</td></tr>`;
          }).join("") || '<tr><td colspan="3">No frequency reaches 50% in any hour.</td></tr>'}</tbody></table>
        </section>
        <p class="note hf-credit">Predictions from ITU-R P.533-14 and P.372, run with the ITU's own software, both ways; the weaker way rates the link. Antennas count as isotropic plus the gains entered.</p>`;
      showHour(hourIndex);
    };
    const showHour = (i: number, fi?: number) => {
      if (!result) return;
      hourIndex = Math.max(0, Math.min(23, i));
      const h = result.hours[hourIndex];
      const slider = form.querySelector<HTMLInputElement>('[data-out="slider"]');
      if (slider) slider.value = String(hourIndex);
      for (const b of form.querySelectorAll<HTMLElement>(".hf-b")) b.toggleAttribute("aria-current", Number(b.dataset.i) === hourIndex);
      const top = bestOf(h);
      const now = form.querySelector<HTMLElement>('[data-out="now"]');
      if (now) now.textContent = top ? `${hh(h.local)}: best ${mhz(top.freqMHz)} MHz, ${Math.round(top.bcr)}% of days` : `${hh(h.local)}`;
      const c = fi === undefined ? top : h.cells[fi];
      const readout = form.querySelector<HTMLElement>('[data-out="readout"]');
      if (readout && c) readout.textContent = `${hh(h.local)}, ${mhz(c.freqMHz)} MHz: ${Math.round(c.bcr)}% of days (${QUALITY[hfQuality(c.bcr)].toLowerCase()}) · A to B ${Math.round(c.ab)}%, B to A ${Math.round(c.ba)}% · median SNR ${Math.round(c.snr)} dB · MUF ${h.opMuf.toFixed(1)} MHz`;
      drawMap();
    };
    const right = form.querySelector<HTMLElement>(".lb-right")!;
    right.addEventListener("click", (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
      if (t) showHour(Number(t.dataset.i), t.dataset.f === undefined ? undefined : Number(t.dataset.f));
    });
    right.addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.out === "slider") showHour(Number(el.value));
      e.stopPropagation();
    });

    // ---- Changes ----
    // Any change works the prediction out again shortly after typing stops.
    const changed = () => {
      save();
      showLocations();
      drawMap();
      clearTimeout(timer);
      timer = setTimeout(() => void predict(), 500);
    };
    form.addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.loc) {
        const p = parseCoordinates(el.value);
        if (!p && el.value.trim()) return;
        state[el.dataset.loc as Side] = p;
        changed();
        if (map && state.a && state.b) fitAll(map);
        return;
      }
      if (!el.name || !(el.name in FIELDS)) return;
      state.fields[el.name] = el.value.slice(0, 80);
      changed();
    });
    form.addEventListener("change", (e) => {
      const sel = e.target as HTMLSelectElement;
      const s = sel.dataset.site as Side | undefined;
      if (!s) return;
      const site = plan.sites.find((x) => x.id === sel.value);
      sel.value = "";
      if (!site) return;
      state[s] = { lat: site.lat, lon: site.lon };
      if (!state.fields[`${s}Name`]) {
        state.fields[`${s}Name`] = site.name;
        field(`${s}Name`).value = site.name;
      }
      changed();
      if (map) fitAll(map);
    });
    for (const b of form.querySelectorAll<HTMLButtonElement>("[data-place]")) b.addEventListener("click", () => setPlacing(b.dataset.place as Side));
    for (const b of form.querySelectorAll<HTMLButtonElement>("[data-locate]")) {
      b.addEventListener("click", () =>
        locateMe(status, (p) => {
          state[b.dataset.locate as Side] = p;
          status("");
          changed();
          if (map) fitAll(map);
        }),
      );
    }
    let resized: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      if (!form.isConnected) return window.removeEventListener("resize", onResize);
      clearTimeout(resized);
      resized = setTimeout(renderResults, 150);
    };
    window.addEventListener("resize", onResize);

    showLocations();
    setupMapFirst(form, { panesKey: PANES_KEY, sidesKey: SIDES_KEY, rightName: "HF prediction" });
    if (state.a && state.b) timer = setTimeout(() => void predict(), 300);
    else status("Place both stations on the map.");
    return form;
  },
};

/** The operational MUF through the day, with the frequencies entered drawn across. */
function mufChart(hours: Hour[], freqs: number[], W: number): string {
  const H = 200;
  const L = 34;
  const R = freqs.length ? 40 : 10;
  const T = 22;
  const B = 24;
  const top = Math.max(8, Math.ceil(Math.max(...hours.map((h) => h.opMuf), ...freqs) + 1));
  const x = (hour: number) => L + (hour / 24) * (W - L - R);
  const y = (f: number) => T + (1 - Math.min(f, top) / top) * (H - T - B);
  const step = top > 20 ? 5 : 2;
  const line = hours.map((h, i) => `${i ? "L" : "M"}${x(h.local + 0.5).toFixed(1)} ${y(h.opMuf).toFixed(1)}`).join("");
  return `
    <svg class="hf-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Operational MUF through the day">
      ${Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).map((f) => `<line class="hf-grid" x1="${L}" x2="${W - R}" y1="${y(f)}" y2="${y(f)}"/><text class="hf-axis" x="${L - 6}" y="${y(f) + 4}" text-anchor="end">${f}</text>`).join("")}
      ${[0, 6, 12, 18].map((h) => `<text class="hf-axis" x="${x(h)}" y="${H - 6}" text-anchor="middle">${hh(h).slice(0, 2)}</text>`).join("")}
      <text class="hf-axis" x="${L - 6}" y="${T - 10}" text-anchor="end">MHz</text>
      <path class="hf-below" d="${line}L${x(hours[hours.length - 1].local + 0.5)} ${y(0)}L${x(hours[0].local + 0.5)} ${y(0)}Z"/>
      ${freqs.map((f) => `<line class="hf-freq" x1="${L}" x2="${W - R}" y1="${y(f)}" y2="${y(f)}"/><text class="hf-flabel" x="${W - R + 4}" y="${y(f) + 4}">${mhz(f)}</text>`).join("")}
      <path class="hf-muf" d="${line}"/>
    </svg>`;
}
