// HF Planner: an HF link between two stations on the map, laid out like the
// Link Analysis: stations and radio on the left, the path on the map, the
// results on the right.
//
// Skywave comes from the ITU's own prediction software (ITU-R P.533 with P.372
// noise, compiled to WebAssembly; lib/hf/), with each station's antenna as a
// gain pattern over real ground (lib/hf/antennaPattern.ts). Ground wave comes
// from NTIA's LFMF model (lib/hf/groundWave.ts), against the same noise. Like
// the Link Analysis, the link is worked out both ways and the weaker way rates
// it. The answer is a reliability: the share of days in the month the link
// meets the signal-to-noise ratio its mode needs, hour by hour, by frequency.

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
import { fromMeters, toMeters } from "../lib/units";
import { rfIcon } from "../ui/rfIcons";
import { parseReport, runInput } from "../lib/hf/hfEngine";
import { ANTENNA_KINDS, type AntennaKind, DEFAULT_LONG_WIRE_M, GROUNDS, nvisLoopPeakDbi, type14 } from "../lib/hf/antennaPattern";
import { groundWaveLoss } from "../lib/hf/groundWave";
import { pickAleSet, pickBackups } from "../lib/hf/ale";
import { forecastSsn, planYear } from "../lib/hf/sunspots";
import { HF_MODES, type HfCell, type HfResult, NOISE_ENVIRONMENTS, type NoiseEnvironment, HF_QUALITY_NAMES, buildDumpInput, buildInput, hfQuality, readMidpoint, readResult, snrDb } from "../lib/hf/hfPlan";

const KEY = "rf-toolkit:hf";
const PANES_KEY = "rf-toolkit:hf-panes";
const SIDES_KEY = "rf-toolkit:hf-sides";
const MAX_FREQS = 12;
/** Frequencies to show when none are entered: the bands an HF net usually works in. */
const SCAN = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16];
/** Every MHz across HF, for finding the LUF. */
const LUF_SCAN = Array.from({ length: 29 }, (_, i) => i + 2);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Ionosphere and noise data per month, as fetched: shown so the first download isn't a surprise. */
const MONTH_MB = 6.5;
/** A wire antenna's height when none is entered, meters (about 25 ft): typical for a field NVIS dipole. */
const DEFAULT_WIRE_M = 7.6;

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
  aAnt: "dipole",
  bAnt: "dipole",
  aHeight: "",
  bHeight: "",
  aLength: "",
  bLength: "",
  aNoise: "RURAL",
  bNoise: "RURAL",
  mode: "ssb",
  freqs: "",
  plan: "fixed",
  scanList: "",
  aleCount: "6",
  month: String(new Date().getMonth() + 1),
  ssn: "",
  ground: "average",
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
  if (old("noise")) fields.aNoise = fields.bNoise = old("noise");
  for (const k of ["mode", "freqs", "month", "ssn"]) if (old(k)) fields[k] = old(k).slice(0, 80);
  if (!ANTENNA_KINDS.some((k) => k.id === fields.aAnt)) fields.aAnt = "dipole";
  if (!ANTENNA_KINDS.some((k) => k.id === fields.bAnt)) fields.bAnt = "dipole";
  return { a: a ? { lat: a.lat, lon: a.lon } : undefined, b: b ? { lat: b.lat, lon: b.lon } : undefined, fields };
}

const num = (v: string) => {
  const x = Number.parseFloat(v);
  return Number.isFinite(x) ? x : undefined;
};
const mhz = (f: number) => (Number.isInteger(f) ? String(f) : f.toFixed(f >= 10 ? 1 : 2).replace(/0$/, ""));
const mhz1 = (f: number) => (Number.isFinite(f) ? f.toFixed(1) : "–");
const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;
/** A cell's reliability in words: ground wave is rated by class (90%+ or 50%+), sky wave to the percent. */
const pct = (c: { bcr: number; carrier: "sky" | "ground" }) => (!Number.isFinite(c.bcr) ? "–" : c.carrier === "ground" ? `${Math.round(c.bcr)}%+` : `${Math.round(c.bcr)}%`);
/** The ratings, best first, with what each means: the map key. */
const RATINGS = [["excellent", "90%+"], ["good", "75–90%"], ["marginal", "50–75%"], ["none", "under 50%"], ["error", ""]] as const;

type Carrier = "sky" | "ground";

/** One frequency in one hour, both ways together, rated by the weaker way: bcr is the wave being shown. */
interface Cell extends HfCell {
  carrier: Carrier;
  /** Sky wave, % of days, the weaker way; NaN when the engine gave no answer. */
  sky: number;
  /** Ground wave alone: its class as a percent (90 on noisy days, 50 on typical days, 0), the weaker way; NaN when not worked out. */
  ground: number;
}

/** One hour of the two-way result, with the path's frequencies. */
interface Hour {
  local: number;
  muf: number;
  fot: number;
  luf: number;
  foF2: number;
  /** The frequencies shown. */
  cells: Cell[];
  /** Every frequency run, for the LUF and the ALE picks. */
  all: Cell[];
}

/** The ALE picks, as frequencies in MHz: the best set to request (backups among them), and what to add to the scan list entered. */
interface AlePlan {
  list: number[];
  best: number[];
  backups: number[];
  fill: number[];
}

const numField = (name: string, label: string, unit: string, attrs = "") =>
  `<label>${label}<span class="input-unit"><input name="${name}" type="number" inputmode="decimal" step="any" ${attrs} /><span class="unit">${unit}</span></span></label>`;

const stationPane = (s: Side, hu: string) => {
  const up = s.toUpperCase();
  return pane(s, s === "a" ? "tx" : "rx", `Station ${up}`, `
    <div class="fields">
      <label class="wide">Name<input name="${s}Name" type="text" maxlength="40" autocomplete="off" placeholder="Station ${up}" /></label>
      <label class="wide">Location<span class="input-unit"><input data-loc="${s}" type="text" autocomplete="off" spellcheck="false" placeholder="Tap the map, or 35.60, -82.55" />${locateButton(`data-locate="${s}"`)}</span></label>
      <label class="wide" data-plan-wrap="${s}" hidden>From the Net Planner<select data-site="${s}"></select></label>
      ${numField(`${s}Power`, "Power", "W", 'min="0" placeholder="20"')}
      <label>Antenna<select name="${s}Ant">${ANTENNA_KINDS.map((k) => `<option value="${k.id}">${k.name}</option>`).join("")}</select></label>
      <span data-height-wrap="${s}">${numField(`${s}Height`, "Height", hu, `min="0" placeholder="${Math.round(fromMeters(DEFAULT_WIRE_M, hu as "ft" | "m"))}"`)}</span>
      <span data-length-wrap="${s}">${numField(`${s}Length`, "Wire length", hu, `min="1" placeholder="${Math.round(fromMeters(DEFAULT_LONG_WIRE_M, hu as "ft" | "m"))}"`)}</span>
      <label class="wide">Noise here<select name="${s}Noise">${NOISE_ENVIRONMENTS.map((n) => `<option value="${n.id}">${n.name}</option>`).join("")}</select></label>
    </div>
    <div class="cotm-tools"><button type="button" class="secondary" data-place="${s}">${rfIcon("pin")}<span>Place on map</span></button></div>`);
};

const template = (hu: string) => `
  <div class="lb-shell floating">
  ${sideToggles("HF prediction")}
  <div class="lb-left">
    ${stationPane("a", hu)}
    ${stationPane("b", hu)}
    ${pane("radio", "radio", "Radio", `
      <div class="fields">
        <label class="wide">Mode<select name="mode">${HF_MODES.map((m) => `<option value="${m.id}">${m.name} (${m.snrDb} dB)</option>`).join("")}</select></label>
        <label class="wide">Plan for<select name="plan"><option value="fixed">Fixed frequency</option><option value="ale">ALE</option></select></label>
        <label class="wide" data-plan="fixed">Frequencies<span class="input-unit"><input name="freqs" type="text" inputmode="decimal" autocomplete="off" placeholder="Blank to scan 2–16 MHz" /><span class="unit">MHz</span></span></label>
        <label class="wide" data-plan="ale">Scan list<span class="input-unit"><input name="scanList" type="text" inputmode="decimal" autocomplete="off" placeholder="Optional: 3.2, 5.4, 7.8" /><span class="unit">MHz</span></span></label>
        <label data-plan="ale">Channels to request<input name="aleCount" type="number" inputmode="numeric" min="1" max="${MAX_FREQS}" step="1" placeholder="6" /></label>
      </div>`)}
    ${pane("conditions", "weather", "Conditions", `
      <div class="fields">
        <label>Month<select name="month">${MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("")}</select></label>
        <label>Sunspot number (R12)<input name="ssn" type="number" inputmode="numeric" min="1" max="311" step="1" data-ssn /></label>
        <label class="wide">Ground<select name="ground">${GROUNDS.map((g) => `<option value="${g.id}">${g.name}</option>`).join("")}</select></label>
      </div>`)}
  </div>

  <div class="lb-map">
    <div class="map hf-map" data-out="map"></div>
    <p class="map-status" data-out="hint"></p>
  </div>

  <aside class="results lb-right">
    <div data-out="ale"></div>
    <section class="card">
      <div class="card-head"><h2 class="with-icon">${PANE_ICONS.pattern}HF prediction</h2><button type="button" class="secondary" data-action="reset">Reset</button></div>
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
    const settings = getSettings();
    const hu = settings.heightUnit === "m" ? "m" : "ft";
    const du = settings.distanceUnit === "km" ? "km" : "mi";
    const form = document.createElement("form");
    form.className = "calculator hf-page map-first";
    form.innerHTML = template(hu);
    form.addEventListener("submit", (e) => e.preventDefault());
    const out = (name: string) => form.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
    const state = load();
    let map: L.Map | undefined;
    let layers: L.LayerGroup | undefined;
    let clearControl: ClearControl | undefined;
    let placing: Side | "" = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = 0;
    const fetchedMonths = new Set<number>();
    // The last results, and the hour picked to show on the map.
    let result: { hours: Hour[]; distanceKm: number; runFreqs: number[]; listed: number[]; ale: boolean; aleCount: number } | undefined;
    // What's shown: the wave picked (sky wave each time the page opens), its hours, frequencies and ALE picks.
    let wave: Carrier = "sky";
    let view: { hours: Hour[]; freqs: number[]; typed: boolean; ale?: AlePlan } | undefined;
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
    const syncFields = () => {
      for (const s of ["a", "b"] as const) {
        const kind = state.fields[`${s}Ant`];
        const info = ANTENNA_KINDS.find((k) => k.id === kind);
        form.querySelector<HTMLElement>(`[data-height-wrap="${s}"]`)!.hidden = !info?.heightLabel;
        form.querySelector<HTMLElement>(`[data-length-wrap="${s}"]`)!.hidden = !info?.length;
        const label = info?.heightLabel;
        const lab = form.querySelector<HTMLElement>(`[data-height-wrap="${s}"] label`);
        if (lab?.firstChild && label) lab.firstChild.textContent = label;
        // Each station's pane is titled with its name.
        form.querySelector(`details[data-pane="${s}"] .pane-title`)!.textContent = nameOf(s);
      }
      for (const el of form.querySelectorAll<HTMLElement>("[data-plan]")) el.hidden = el.dataset.plan !== state.fields.plan;
      // Blank uses NOAA's forecast for the month, shown as the placeholder.
      const month = Number(state.fields.month) || new Date().getMonth() + 1;
      form.querySelector<HTMLInputElement>("[data-ssn]")!.placeholder = String(forecastSsn(planYear(month), month));
    };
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
    const qualityColor = (q: string) => {
      if (q === "good") return "#7fd07f";
      const [r, g, b] = cssColor(q === "excellent" ? "--good" : q === "marginal" ? "--warning" : q === "none" ? "--critical" : "--muted");
      return `rgb(${r},${g},${b})`;
    };
    /** An hour's best cell; one with an answer beats one without. */
    const bestOf = (h: Hour) => h.cells.reduce<Cell | undefined>((p, c) => (!p || (Number.isFinite(c.bcr) && !(p.bcr >= c.bcr)) ? c : p), undefined);
    const drawMap = () => {
      if (!map) return;
      layers?.remove();
      layers = L.layerGroup().addTo(map);
      clearControl?.setVisible(!!(state.a || state.b));
      if (state.a && state.b) {
        // The great-circle path, colored by the best frequency at the hour picked.
        const pts = samplePath(state.a, state.b, 96).map((p) => [p.lat, p.lon] as [number, number]);
        const h = view?.hours[hourIndex];
        const best = h ? bestOf(h) : undefined;
        const q = best ? hfQuality(best.bcr) : "";
        const line = L.polyline(pts, {
          color: q ? qualityColor(q) : `rgb(${cssColor("--accent").join(",")})`,
          weight: q === "none" || q === "error" ? 4 : 5,
          opacity: 0.95,
          dashArray: q === "none" || q === "error" ? "2 8" : q === "marginal" ? "10 6" : undefined,
          lineCap: "round",
        }).addTo(layers);
        const dist = fromMeters(distanceBetweenM(state.a, state.b), du);
        line.bindTooltip(`${escapeHtml(nameOf("a"))} to ${escapeHtml(nameOf("b"))}<br>${dist < 10 ? dist.toFixed(1) : Math.round(dist)} ${du}${h && best && Number.isFinite(best.bcr) ? `<br>${hh(h.local)}: ${mhz(best.freqMHz)} MHz by ${best.carrier} wave, ${pct(best)} of days` : ""}`, { sticky: true });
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
      hint(placing ? `Tap the map to place ${nameOf(placing)}.` : !state.a ? `Tap the map to place ${nameOf("a")}.` : !state.b ? `Tap the map to place ${nameOf("b")}.` : "");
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
    /** A station's antenna: its kind, its height in meters, its gain pattern file and its ground-wave polarization and gain. */
    const antennaOf = (s: Side, ground: (typeof GROUNDS)[number]) => {
      const kind = state.fields[`${s}Ant`] as AntennaKind;
      const typed = num(state.fields[`${s}Height`]);
      const info = ANTENNA_KINDS.find((k) => k.id === kind);
      const heightM = !info?.heightLabel ? 2 : typed !== undefined && typed > 0 ? toMeters(typed, hu) : DEFAULT_WIRE_M;
      const len = num(state.fields[`${s}Length`]);
      const lengthM = len !== undefined && len > 0 ? toMeters(len, hu) : DEFAULT_LONG_WIRE_M;
      const path = `/ant/${s}.14`;
      const file = kind === "isotropic" ? undefined : type14(kind, heightM, ground.ground, `${kind} ${heightM.toFixed(1)} m`, lengthM);
      // Ground wave: LFMF's basic loss plus each end's gain along the ground. A vertical (or
      // the isotropic stand-in) launches it vertically; wires and loops horizontally. The
      // vehicle loop's gain toward the horizon is its published gain less its fall-off there.
      const vertical = kind === "whip" || kind === "isotropic";
      const gwGainDbi = (mhzF: number) => (kind === "whip" ? 4.77 : kind === "isotropic" ? 0 : kind === "nvis-loop" ? nvisLoopPeakDbi(mhzF) - 10 : 2.15);
      return { kind, heightM, path, file, vertical, gwGainDbi };
    };

    const predict = async () => {
      const a = state.a;
      const b = state.b;
      if (!a || !b) {
        result = undefined;
        renderResults();
        return status(!a && !b ? "Place both stations on the map." : `Place ${nameOf(!a ? "a" : "b")} on the map.`);
      }
      if (distanceBetweenM(a, b) < 1000) return status("Put the two stations at least 1 km apart.");
      const f = state.fields;
      const month = Number(f.month) || new Date().getMonth() + 1;
      const year = planYear(month);
      const ssn = num(f.ssn) ?? forecastSsn(year, month);
      if (ssn < 1 || ssn > 311) return status("The sunspot number runs from 1 to 311.");
      const ale = f.plan === "ale";
      const typed = (ale ? f.scanList : f.freqs).split(/[\s,;]+/).map(Number.parseFloat).filter((x) => Number.isFinite(x) && x > 0);
      const bad = typed.find((x) => x < 2 || x > 30);
      if (bad !== undefined) return status(`${bad} MHz is outside 2 to 30 MHz, the range the prediction covers.`);
      const listed = [...new Set(typed)].sort((x, y) => x - y).slice(0, MAX_FREQS);
      // The engine also runs every MHz, for the LUF and the ALE picks.
      const runFreqs = [...new Set([...listed, ...LUF_SCAN])].sort((x, y) => x - y);
      const mode = HF_MODES.find((m) => m.id === f.mode) ?? HF_MODES[0];
      const ground = GROUNDS.find((g) => g.id === f.ground) ?? GROUNDS[2];
      const ant = { a: antennaOf("a", ground), b: antennaOf("b", ground) };
      const files: Record<string, string> = {};
      for (const s of ["a", "b"] as const) if (ant[s].file) files[ant[s].path] = ant[s].file!;
      const powerW = (s: Side) => num(f[`${s}Power`]) ?? 20;
      const inputs = (tx: Side, rx: Side) => ({
        tx: state[tx]!, rx: state[rx]!, year, month, ssn, powerW: powerW(tx), freqsMHz: runFreqs, mode,
        noise: f[`${rx}Noise`] as NoiseEnvironment, txGainDbi: 0, rxGainDbi: 0, reliabilityPct: 90,
        txAntFile: ant[tx].file ? ant[tx].path : undefined, rxAntFile: ant[rx].file ? ant[rx].path : undefined,
      });
      const id = ++running;
      status(fetchedMonths.has(month) ? "Working it out…" : `Loading ${MONTHS[month - 1]} data (${MONTH_MB} MB)…`);
      try {
        const run = async (text: string) => (await runInput(text, [month], files)).report;
        const ab = readResult(parseReport(await run(buildInput(inputs("a", "b")))), runFreqs);
        if (id !== running) return;
        const ba = readResult(parseReport(await run(buildInput(inputs("b", "a")))), runFreqs);
        if (id !== running) return;
        const mid = readMidpoint(await run(buildDumpInput(inputs("a", "b"))));
        if (id !== running) return;
        // Ground wave: the same loss both ways; the polarization is the worse of the two ends'.
        const km = ab.distanceKm;
        const gwLoss = await Promise.all(runFreqs.map((mhzF) => groundWaveLoss({ hTxM: ant.a.heightM, hRxM: ant.b.heightM, mhz: mhzF, km, er: ground.ground.er, sigma: ground.ground.sigma, vertical: ant.a.vertical && ant.b.vertical })));
        if (id !== running) return;
        fetchedMonths.add(month);
        const gw = { loss: gwLoss, gains: runFreqs.map((x) => ant.a.gwGainDbi(x) + ant.b.gwGainDbi(x)), powerDbw: { a: 10 * Math.log10(powerW("a")), b: 10 * Math.log10(powerW("b")) } };
        const hours = combine(ab, ba, mid, runFreqs, gw, mode.snrDb, mode.bandwidthHz, month);
        result = { hours, distanceKm: km, runFreqs, listed, ale, aleCount: Math.max(1, Math.min(MAX_FREQS, Math.round(num(f.aleCount) ?? 6))) };
        status("");
        renderResults();
      } catch (e) {
        if (id !== running) return;
        const message = (e as Error).message;
        // A failed fetch means no connection, even when the browser thinks it's online.
        const offline = !navigator.onLine || (!fetchedMonths.has(month) && /fetch|network|load/i.test(message));
        status(
          offline
            ? `No connection, and ${MONTHS[month - 1]}'s data isn't saved. Save months in App Health.`
            : message.startsWith("The HF engine")
              ? `${message} Try again.`
              : `The prediction didn't run: ${message}`,
        );
      }
    };

    /**
     * Both ways together, in this device's local hours from midnight. Each frequency is rated by
     * the weaker way, sky wave and ground wave apart. Ground wave holds steady from day to day
     * while the noise varies, so it counts as excellent when it clears the mode's SNR even on a
     * noisy day (upper decile of the noise), marginal when it clears it on a typical day.
     */
    const combine = (ab: HfResult, ba: HfResult, mid: { foF2: number }[], runFreqs: number[], gw: { loss: number[]; gains: number[]; powerDbw: { a: number; b: number } }, snrReq: number, bw: number, monthNum: number): Hour[] => {
      const year = new Date().getFullYear();
      const month = monthNum - 1;
      const groundPct = (way: HfResult, txDbw: number, h: number, k: number) => {
        const c = way.hours[h].cells[k];
        const loss = gw.loss[k];
        if (!c || !Number.isFinite(loss)) return Number.NaN;
        const snr = snrDb(txDbw + gw.gains[k] - loss, c.noiseDb, bw);
        return snr - c.noiseUpperDb >= snrReq ? 90 : snr >= snrReq ? 50 : 0;
      };
      return ab.hours
        .map((h, i) => {
          const r = ba.hours[i];
          // Every frequency, both ways, for the LUF.
          const all = runFreqs.map((freq, k) => {
            const x = h.cells[k];
            const y = r.cells[k];
            // Math.min carries a NaN through: no answer either way is no answer.
            const ground = Math.min(groundPct(ab, gw.powerDbw.a, i, k), groundPct(ba, gw.powerDbw.b, i, k));
            const sky = x && y ? Math.min(x.bcr, y.bcr) : Number.NaN;
            const weakSky = y && x && y.bcr < x.bcr ? y : (x ?? y);
            return { ...(weakSky as HfCell), freqMHz: freq, bcr: sky, carrier: "sky" as Carrier, sky, ground };
          });
          const luf = all.find((c) => c.sky >= 50)?.freqMHz ?? Number.NaN;
          return {
            local: new Date(Date.UTC(year, month, 15, h.utcHour, 30)).getHours(),
            muf: Math.min(h.opMuf, r.opMuf),
            fot: Math.min(h.opMuf90, r.opMuf90),
            luf,
            foF2: mid[h.utcHour]?.foF2 ?? Number.NaN,
            cells: all,
            all,
          };
        })
        .sort((x, y) => x.local - y.local);
    };

    // ---- Results ----
    /** The hours as the wave picked shows them, with the frequencies shown and, for ALE, the picks. */
    const makeView = () => {
      if (!result) return undefined;
      const { runFreqs, listed } = result;
      const hours = result.hours.map((h) => {
        const all = h.all.map((c) => ({ ...c, bcr: wave === "sky" ? c.sky : c.ground, carrier: wave }));
        return { ...h, all, cells: all };
      });
      let ale: AlePlan | undefined;
      if (result.ale) {
        const rel = hours.map((h) => h.all.map((c) => (Number.isFinite(c.bcr) ? c.bcr : 0)));
        const count = result.aleCount;
        const at = (ks: number[]) => ks.map((k) => runFreqs[k]).sort((x, y) => x - y);
        const listK = listed.map((x) => runFreqs.indexOf(x));
        // Picks come from whole MHz across HF: what to ask for, near enough.
        const grid = LUF_SCAN.map((x) => runFreqs.indexOf(x));
        const main = pickAleSet(rel, count, [], grid);
        const backups = pickBackups(rel, count - main.length, main, grid);
        ale = { list: listed, best: at([...main, ...backups]), backups: at(backups), fill: listed.length ? at(pickAleSet(rel, 2, listK, grid)) : [] };
      }
      const freqs = listed.length ? listed : ale?.best.length ? ale.best : SCAN;
      for (const h of hours) h.cells = freqs.map((x) => h.all[runFreqs.indexOf(x)]);
      return { hours, freqs, typed: listed.length > 0 || !!ale?.best.length, ale };
    };
    /** Good or better: 75% of days and up. */
    const goodPlus = (x: number) => x >= 75;
    /** The ALE card: the best channels to request and, for a scan list entered, how it holds up and what fills its gaps. */
    const aleCard = (ale: AlePlan) => {
      const { hours } = view!;
      const runFreqs = result!.runFreqs;
      const rel = (f: number) => hours.map((h) => h.all[runFreqs.indexOf(f)]?.bcr ?? Number.NaN);
      const goodHours = (set: number[]) => hours.filter((_, i) => set.some((f) => goodPlus(rel(f)[i]))).length;
      const table = (set: number[], roles = false) =>
        `<table class="ledger ipn-cables hf-ale"><thead><tr><th>Frequency</th><th>Good+ h</th><th>Marginal+ h</th>${roles ? "<th>Role</th>" : ""}</tr></thead><tbody>${set.map((f) => `<tr><td class="mono">${mhz(f)} MHz</td><td class="mono">${rel(f).filter(goodPlus).length}</td><td class="mono">${rel(f).filter((x) => x >= 50).length}</td>${roles ? `<td>${ale.backups.includes(f) ? "Backup" : "Main"}</td>` : ""}</tr>`).join("")}</tbody></table>`;
      const chip = (label: string, set: number[]) => `<div><span class="hf-label">${label}</span><b>${goodHours(set)} of 24 h good+</b></div>`;
      const withFill = [...ale.list, ...ale.fill];
      const listed = ale.list.length > 0;
      return `
        <section class="card">
          <div class="card-head"><h2 class="with-icon">${PANE_ICONS.radio}ALE frequencies</h2></div>
          <div class="hf-head hf-tally">
            ${listed ? chip("Scan list", ale.list) : ""}
            ${ale.fill.length ? chip(`With ${ale.fill.length} added`, withFill) : ""}
            ${chip(`Best ${ale.best.length || ""} to request`, ale.best)}
          </div>
          ${listed ? `<h3 class="hf-sub">Scan list</h3>${table(ale.list)}` : ""}
          ${ale.fill.length ? `<h3 class="hf-sub">Add to the scan list</h3>${table(ale.fill)}` : ""}
          ${listed ? `<h3 class="hf-sub">Best ${ale.best.length} to request</h3>` : ""}
          ${ale.best.length ? table(ale.best, true) : "<p>No frequency works on this path.</p>"}
        </section>`;
    };
    const renderResults = () => {
      view = makeView();
      if (!result || !view) {
        out("summary").innerHTML = "";
        out("more").innerHTML = "";
        out("ale").innerHTML = "";
        drawMap();
        return;
      }
      const { distanceKm } = result;
      const { hours, freqs, typed, ale } = view;
      const tz = -new Date().getTimezoneOffset() / 60;
      const tzText = `UTC${tz === 0 ? "" : tz > 0 ? `+${tz}` : `−${-tz}`}`;
      const dist = fromMeters(distanceKm * 1000, du);
      const best = hours.map(bestOf);
      const goodHours = best.filter((c) => c && goodPlus(c.bcr)).length;
      const waveName = wave === "sky" ? "Sky wave" : "Ground wave";
      out("summary").innerHTML = `
        <div class="seg hf-wave" role="group" aria-label="Wave">
          <button type="button" data-wave="sky" aria-pressed="${wave === "sky"}">Sky wave</button>
          <button type="button" data-wave="ground" aria-pressed="${wave === "ground"}">Ground wave</button>
        </div>
        <div class="hf-head">
          <div><span class="hf-label">Path</span><b>${dist < 10 ? dist.toFixed(1) : Math.round(dist)} ${du}</b></div>
          <div><span class="hf-label">Hours good or better</span><b>${goodHours} of 24</b></div>
        </div>
        <div class="hf-hour">
          <input type="range" data-out="slider" min="0" max="23" step="1" aria-label="Hour of the day" />
          <p class="hf-now" data-out="now"></p>
          <div class="hf-freqs" data-out="hourFreqs"></div>
        </div>
        <h3 class="hf-sub">Best ${ale ? "channel" : "frequency"} by hour (${tzText})</h3>
        <div class="hf-best">${hours.map((h, i) => {
          const c = best[i];
          const q = c ? hfQuality(c.bcr) : "error";
          return `<button type="button" class="hf-b hf-${q}" data-i="${i}" aria-label="${hh(h.local)}: ${c ? `${mhz(c.freqMHz)} MHz, ${HF_QUALITY_NAMES[q]}` : "no answer"}"><i>${hh(h.local)}</i><b>${c && q !== "error" && q !== "none" ? `${mhz(c.freqMHz)} MHz` : HF_QUALITY_NAMES[q]}</b><span>${c && q !== "error" && !(q === "none" && wave === "ground") ? pct(c) : "–"}</span></button>`;
        }).join("")}</div>
        <h3 class="hf-sub">${waveName} by frequency (${tzText})</h3>
        <div class="hf-times" aria-hidden="true"><span></span>${[0, 6, 12, 18].map((h) => `<i style="grid-column:${h + 2} / span 6">${hh(h).slice(0, 2)}</i>`).join("")}</div>
        ${freqs.map((f, fi) => `<div class="hf-row"><b class="mono">${mhz(f)}</b>${hours.map((h, i) => `<i class="hf-${hfQuality(h.cells[fi]?.bcr ?? Number.NaN)}" data-i="${i}" data-f="${fi}"></i>`).join("")}</div>`).join("")}
        <div class="hf-key">${RATINGS.filter(([q]) => wave === "sky" || q !== "good").map(([q, range]) => `<span><i class="hf-${q}"></i>${HF_QUALITY_NAMES[q]}${range && wave === "sky" ? ` ${range}` : ""}</span>`).join("")}</div>`;
      const W = Math.round(Math.max(280, (form.querySelector(".lb-right")?.clientWidth ?? 360) - 34));
      out("more").innerHTML = `
        <section class="card">
          <h2 class="ipn-h">MUF, FOT, LUF and Critical Frequency</h2>
          ${freqChart(hours, typed ? freqs : [], W)}
          <div class="hf-key hf-lines"><span><i class="hf-k-muf"></i>MUF</span><span><i class="hf-k-fot"></i>FOT</span><span><i class="hf-k-luf"></i>LUF</span><span><i class="hf-k-fof2"></i>Critical Frequency</span></div>
        </section>`;
      out("ale").innerHTML = ale ? aleCard(ale) : "";
      showHour(hourIndex);
    };
    const showHour = (i: number, fi?: number) => {
      if (!view) return;
      hourIndex = Math.max(0, Math.min(23, i));
      const h = view.hours[hourIndex];
      const slider = form.querySelector<HTMLInputElement>('[data-out="slider"]');
      if (slider) slider.value = String(hourIndex);
      for (const b of form.querySelectorAll<HTMLElement>(".hf-b")) b.toggleAttribute("aria-current", Number(b.dataset.i) === hourIndex);
      const top = bestOf(h);
      const now = form.querySelector<HTMLElement>('[data-out="now"]');
      const c = fi === undefined ? top : h.cells[fi];
      const q = c ? hfQuality(c.bcr) : "error";
      if (now) now.textContent = !c || q === "error" ? `${hh(h.local)} · Error: no prediction` : q === "none" && wave === "ground" ? `${hh(h.local)} · No link` : `${hh(h.local)} · ${mhz(c.freqMHz)} MHz · ${HF_QUALITY_NAMES[q]} · ${pct(c)} of days`;
      for (const cell of form.querySelectorAll<HTMLElement>(".hf-row > i")) cell.toggleAttribute("aria-current", fi !== undefined && Number(cell.dataset.i) === hourIndex && Number(cell.dataset.f) === fi);
      const freqs = form.querySelector<HTMLElement>('[data-out="hourFreqs"]');
      if (freqs) freqs.innerHTML = [["MUF", h.muf], ["FOT", h.fot], ["LUF", h.luf], ["Critical Frequency", h.foF2]].map(([k, v]) => `<span><i>${k}</i><b>${mhz1(v as number)}</b></span>`).join("");
      drawMap();
    };
    const right = form.querySelector<HTMLElement>(".lb-right")!;
    right.addEventListener("click", (e) => {
      const w = (e.target as HTMLElement).closest<HTMLElement>("[data-wave]");
      if (w) {
        wave = w.dataset.wave as Carrier;
        renderResults();
        return;
      }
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
      syncFields();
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
    // Reset puts every field back to its default (the month to this month),
    // keeping both stations' locations and names.
    form.querySelector('[data-action="reset"]')!.addEventListener("click", () => {
      for (const [k, v] of Object.entries(FIELDS)) {
        if (k === "aName" || k === "bName") continue;
        const value = k === "month" ? String(new Date().getMonth() + 1) : v;
        state.fields[k] = value;
        field(k).value = value;
      }
      changed();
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
    syncFields();
    setupMapFirst(form, { panesKey: PANES_KEY, sidesKey: SIDES_KEY, rightName: "HF prediction" });
    if (state.a && state.b) timer = setTimeout(() => void predict(), 300);
    else status("Place both stations on the map.");
    return form;
  },
};

/** MUF, FOT, LUF and the midpoint's critical frequency through the day, with the frequencies entered drawn across. */
function freqChart(hours: Hour[], freqs: number[], W: number): string {
  const H = 210;
  const L = 34;
  const R = freqs.length ? 40 : 10;
  const T = 22;
  const B = 24;
  const vals = hours.flatMap((h) => [h.muf, h.foF2]).filter(Number.isFinite);
  const top = Math.max(8, Math.ceil(Math.max(...vals, ...freqs) + 1));
  const x = (hour: number) => L + (hour / 24) * (W - L - R);
  const y = (f: number) => T + (1 - Math.min(f, top) / top) * (H - T - B);
  const step = top > 20 ? 5 : 2;
  const line = (pick: (h: Hour) => number) => {
    let d = "";
    let pen = false;
    for (const h of hours) {
      const v = pick(h);
      if (!Number.isFinite(v)) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${x(h.local + 0.5).toFixed(1)} ${y(v).toFixed(1)}`;
      pen = true;
    }
    return d;
  };
  // The usable band: from the LUF (or the bottom when none) up to the FOT.
  const band = `${hours.map((h, i) => `${i ? "L" : "M"}${x(h.local + 0.5).toFixed(1)} ${y(h.fot).toFixed(1)}`).join("")}${[...hours].reverse().map((h) => `L${x(h.local + 0.5).toFixed(1)} ${y(Number.isFinite(h.luf) && h.luf < h.fot ? h.luf : h.fot).toFixed(1)}`).join("")}Z`;
  return `
    <svg class="hf-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="MUF, FOT, LUF and critical frequency through the day">
      ${Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).map((f) => `<line class="hf-grid" x1="${L}" x2="${W - R}" y1="${y(f)}" y2="${y(f)}"/><text class="hf-axis" x="${L - 6}" y="${y(f) + 4}" text-anchor="end">${f}</text>`).join("")}
      ${[0, 6, 12, 18].map((h) => `<text class="hf-axis" x="${x(h)}" y="${H - 6}" text-anchor="middle">${hh(h).slice(0, 2)}</text>`).join("")}
      <text class="hf-axis" x="${L - 6}" y="${T - 10}" text-anchor="end">MHz</text>
      <path class="hf-band" d="${band}"/>
      ${freqs.map((f) => `<line class="hf-freq" x1="${L}" x2="${W - R}" y1="${y(f)}" y2="${y(f)}"/><text class="hf-flabel" x="${W - R + 4}" y="${y(f) + 4}">${mhz(f)}</text>`).join("")}
      <path class="hf-l-fof2" d="${line((h) => h.foF2)}"/>
      <path class="hf-l-luf" d="${line((h) => h.luf)}"/>
      <path class="hf-l-fot" d="${line((h) => h.fot)}"/>
      <path class="hf-l-muf" d="${line((h) => h.muf)}"/>
    </svg>`;
}
