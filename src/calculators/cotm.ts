// Comms on the Move: lay a route, mark checkpoints on it, and see how a
// transmitter driving it does. Link shows the route colored by the link to the
// best of one or more fixed stations; Coverage steps the vehicle along the route with its coverage.
// The math is in lib/cotm.ts; terrain comes from the same tiles as Coverage.

import { parseCoordinates } from "../lib/coords";
import { pathLossInBackground } from "./pathLossPool";
import { loadErrorText } from "../lib/errors";
import * as L from "leaflet";
import type { Calculator } from ".";
import { type ClearControl, type Control3D, DATA_ATTRIBUTION, add3DControl, addClearControl, createMap, showDefaultView } from "./mapKit";
import { PANE_ICONS, pane, setupMapFirst, sideToggles } from "./mapFirst";
import { radioMarker } from "./radioIcon";
import { twoTap } from "./twoTap";
import { cssColor } from "./theme";
import { loadTiles } from "./tileElevation";
import { deratedSensitivity, fallbackEnvironment, getSettings } from "./settingsStore";
import { globalK, readModel } from "./modelFields";
import { connectorsDb } from "../lib/appSettings";
import { findEnvironment, withTreeHeight } from "../lib/environment";
import { AUTO_ENVIRONMENT } from "../lib/landCover";
import { type LatLon, distanceBetweenM, samplePath } from "../lib/geo";
import { EARTH_RADIUS_M } from "../lib/horizon";
import { sampleCount } from "../lib/profile";
import { ElevationGrid, chooseZoom, tilesCovering } from "../lib/terrainTiles";
import { MAX_IMPORT_BYTES, emptyImportText, importRoute } from "../lib/tak";
import { MAX_ROUTES, type PlanRoute, loadPlan, newId, savePlan } from "../lib/plan";
import { MODES, VOICE_QUALITIES, qualityAllowanceDb } from "../lib/modes";
import { fromMeters, toMeters, wattsToDbm } from "../lib/units";
import { escapeHtml } from "../lib/html";
import { rfIcon } from "../ui/rfIcons";
import { marginAt } from "../lib/coverage";
import { cumulative, coveragePositions, pointAlong, projectOnRoute, routeLengthM, sampleRoute } from "../lib/route";
import { type CotmRadios, type CotmStation, type CoverageSpot, type RouteStep, hearingRuns, hearingStations, routeLink, routeRuns, routeShares, spotMargins, spotSamples, stationSpots } from "../lib/cotm";
import { linkLineStyle, linkQuality } from "../lib/linkLines";
import type { EditField, Link3D, Point3D } from "../lib/scene3d";

const KEY = "rf-toolkit:cotm";
const PANES_KEY = "rf-toolkit:cotm-panes";
const SIDES_KEY = "rf-toolkit:cotm-sides";
const MAX_ROUTE_POINTS = 500;
const MAX_CHECKPOINTS = 30;
const MAX_STATIONS = 10;
/** Checkpoints from a file are kept when they're this close to the route, meters. */
const NEAR_ROUTE_M = 1000;
/** Coverage detail per spot: the Coverage tool's Standard. */
const DETAIL = { radials: 120, steps: 120 };

interface Checkpoint {
  name: string;
  lat: number;
  lon: number;
  note?: string;
}

/** A fixed station; blank radio fields use the Stations pane's. */
interface Station extends Checkpoint {
  power?: string;
  gain?: string;
  height?: string;
}

interface CotmState {
  mode: "link" | "coverage";
  route: LatLon[];
  checkpoints: Checkpoint[];
  /** Fixed stations for Link, named points like the checkpoints. */
  stations: Station[];
  fields: Record<string, string>;
}

const FIELD_DEFAULTS: Record<string, string> = {
  freq: "",
  modulation: "fm-narrow",
  voiceQuality: "readable",
  sens: "",
  vPower: "50",
  vGain: "",
  vHeight: "",
  sPower: "50",
  sGain: "",
  sHeight: "",
  radius: "",
};

const num = (v: unknown) => {
  const x = typeof v === "string" ? Number.parseFloat(v) : Number.NaN;
  return Number.isFinite(x) ? x : undefined;
};
const okPoint = (p: unknown): p is LatLon => {
  const o = p as LatLon;
  return !!o && Number.isFinite(o.lat) && Number.isFinite(o.lon) && Math.abs(o.lat) <= 90 && Math.abs(o.lon) <= 180;
};

/** Named points from storage, checked one by one. */
const named = (list: unknown, max: number): Checkpoint[] =>
  (Array.isArray(list) ? list : [])
    .filter(okPoint)
    .slice(0, max)
    .map((c) => {
      const o = c as Station;
      const out: Station = { lat: c.lat, lon: c.lon, name: typeof o.name === "string" ? o.name.slice(0, 40) : "" };
      if (typeof o.note === "string" && o.note) out.note = o.note.slice(0, 120);
      for (const k of ["power", "gain", "height"] as const) if (typeof o[k] === "string" && o[k]) out[k] = o[k]!.slice(0, 12);
      return out;
    });
const routePoints = (list: unknown): LatLon[] => (Array.isArray(list) ? list : []).filter(okPoint).slice(0, MAX_ROUTE_POINTS).map((p) => ({ lat: p.lat, lon: p.lon }));


/** The saved state, checked field by field. */
function loadState(): CotmState {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    // Start fresh.
  }
  const fields: Record<string, string> = { ...FIELD_DEFAULTS };
  const f = (raw.fields ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(FIELD_DEFAULTS)) if (typeof f[k] === "string") fields[k] = (f[k] as string).slice(0, 40);
  const route = routePoints(raw.route);
  const checkpoints = named(raw.checkpoints, MAX_CHECKPOINTS);
  const stations = named(raw.stations, MAX_STATIONS);
  // Before several stations: one site, named in the fields.
  if (!stations.length && okPoint(raw.site)) stations.push({ lat: raw.site.lat, lon: raw.site.lon, name: typeof f.sName === "string" ? f.sName.slice(0, 40) : "" });
  return { mode: raw.mode === "coverage" ? "coverage" : "link", route, checkpoints, stations, fields };
}

const numField = (name: string, label: string, unit: string, attrs = "") =>
  `<label>${label}<span class="input-unit"><input name="${name}" type="number" inputmode="decimal" step="any" ${attrs} /><span class="unit"${unit === "H" ? " data-hu" : unit === "D" ? " data-du" : ""}>${unit === "H" || unit === "D" ? "" : unit}</span></span></label>`;

const RADIO_MODES = MODES;

const template = `
  <div class="lb-shell floating">
  ${sideToggles("results")}
  <div class="lb-left">
    ${pane("route", "pin", "Route", `
      <div class="cotm-tools">
        <button type="button" class="secondary" data-action="draw">${rfIcon("pin")}<span>Draw route</span></button>
        <button type="button" class="secondary" data-action="undo">Undo point</button>
        <button type="button" class="secondary" data-action="import">${rfIcon("upload")}Import</button>
        <button type="button" class="secondary danger-link" data-action="clearRoute">Clear route</button>
      </div>
      <input type="file" data-out="picker" accept=".kml,.kmz,.gpx,.zip,.cot,.xml" hidden />
      <p class="note" data-out="routeInfo"></p>
      <div class="cotm-save">
        <input type="text" data-out="saveName" maxlength="40" placeholder="Route name" aria-label="Route name" autocomplete="off" />
        <button type="button" class="secondary" data-action="saveRoute">Save route</button>
      </div>
      <p class="rs-label" data-out="savedHead">Routes in the plan</p>
      <ul class="cp-list saved-routes" data-out="saved"></ul>`)}
    ${pane("checkpoints", "sites", "Checkpoints", `
      <ul class="cp-list" data-out="cps"></ul>
      <div class="cotm-tools"><button type="button" class="secondary" data-action="addCp">${rfIcon("pin")}<span>Add checkpoint</span></button><input type="text" data-at="cp" placeholder="Or type lat, lon or MGRS" aria-label="Add a checkpoint at a location" autocomplete="off" spellcheck="false" /></div>`)}
    ${pane("radio", "radio", "Radio", `
      <div class="fields">
        ${numField("freq", "Frequency", "MHz", 'min="0" placeholder="150"')}
        <label>Modulation<select name="modulation">${RADIO_MODES.map((m) => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join("")}</select></label>
        <label data-show="voice">Voice quality<select name="voiceQuality">${VOICE_QUALITIES.filter((q) => q.id !== "threshold").map((q) => `<option value="${q.id}">${q.name}</option>`).join("")}</select></label>
        ${numField("sens", "Sensitivity", "dBm", 'max="0" placeholder="−116"')}
      </div>`)}
    ${pane("vehicle", "tx", "Vehicle", `
      <div class="fields">
        ${numField("vPower", "Power", "W", 'min="0"')}
        ${numField("vGain", "Antenna gain", "dBi", "")}
        ${numField("vHeight", "Antenna height", "H", 'min="0"')}
      </div>`)}
    ${pane("station", "rx", "Stations", `
      <div data-show="link">
        <ul class="cp-list" data-out="stations"></ul>
        <div class="cotm-tools"><button type="button" class="secondary" data-action="placeSite">${rfIcon("pin")}<span>Add station</span></button><input type="text" data-at="site" placeholder="Or type lat, lon or MGRS" aria-label="Add a station at a location" autocomplete="off" spellcheck="false" /></div>
        <label class="cotm-from">From the Net Planner<select data-out="fromPlan" aria-label="Stations from the Net Planner"></select></label>
      </div>
      <p class="note" data-show="link">Every station uses this radio:</p>
      <div class="fields">
        ${numField("sPower", "Power", "W", 'min="0"')}
        ${numField("sGain", "Antenna gain", "dBi", "")}
        ${numField("sHeight", "Antenna height", "H", 'min="0"')}
      </div>`)}
  </div>

  <div class="lb-map">
    <div class="map cotm-map" data-out="map"></div>
    <p class="map-status" data-out="hint"></p>
  </div>

  <aside class="results lb-right">
    <section class="card">
      <div class="card-head"><h2 class="with-icon">${PANE_ICONS.mapping}COTM Planner</h2></div>
      <div class="seg cotm-mode" role="group" aria-label="Analysis">
        <button type="button" data-mode="link">Link</button>
        <button type="button" data-mode="coverage">Coverage</button>
      </div>
      <div class="fields" data-show="coverage">${numField("radius", "Radius", "D", 'min="0" placeholder="10"')}</div>
      <div class="run-row"><button type="button" data-action="run">Run analysis</button></div>
      <p class="note" data-out="status" role="status"></p>
      <div data-out="results"></div>
    </section>
  </aside>
  </div>
`;

export const cotmCalculator: Calculator = {
  id: "cotm",
  title: "COTM Planner",
  shortTitle: "COTM",
  render() {
    const form = document.createElement("form");
    form.className = "calculator cotm-page map-first";
    form.innerHTML = template;
    form.addEventListener("submit", (e) => e.preventDefault());
    const out = (name: string) => form.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
    const settings = getSettings();
    const hu = settings.heightUnit === "m" ? "m" : "ft";
    const du = settings.distanceUnit === "km" ? "km" : "mi";

    const state = loadState();
    // The map tap's job: add route points, add a checkpoint, or place the site.
    let tool: "" | "draw" | "cp" | "site" = "";
    let map: L.Map | undefined;
    let layers: L.LayerGroup | undefined;
    let vehicle: L.Marker | undefined;
    let spotLines: L.LayerGroup | undefined;
    let overlay: L.ImageOverlay | undefined;
    // The coverage image now on the map, for the 3D view.
    let overlay3d: { url: string; bounds: { north: number; south: number; east: number; west: number } } | undefined;
    let view3d: Control3D | undefined;
    let clearControl: ClearControl | undefined;
    let running: AbortController | undefined;
    // The last results, cleared when what they depend on changes.
    let linkSteps: RouteStep[] | undefined;
    let spots: CoverageSpot[] = [];
    let spotIndex = 0;
    let playing: number | undefined;

    const save = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
      } catch {
        out("hint").textContent = "This browser wouldn't save the route.";
      }
    };
    const hint = (t: string) => {
      out("hint").textContent = t;
      view3d?.refresh();
    };
    const distText = (m: number) => {
      const v = fromMeters(m, du);
      return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${du}`;
    };
    const cpName = (i: number) => state.checkpoints[i].name.trim() || `CP${i + 1}`;
    const stLetter = (i: number) => String.fromCharCode(65 + i);
    const stName = (i: number) => state.stations[i]?.name.trim() || `Station ${stLetter(i)}`;
    const dbText = (m: number) => `${m < 0 ? "−" : ""}${Math.abs(m).toFixed(1)} dB`;

    // ---- Fields ----
    for (const [k, v] of Object.entries(state.fields)) field(k).value = v;
    for (const el of form.querySelectorAll("[data-hu]")) el.textContent = hu;
    for (const el of form.querySelectorAll("[data-du]")) el.textContent = du;
    const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    input("vGain").placeholder = String(settings.antennaGainDbi);
    input("sGain").placeholder = String(settings.antennaGainDbi);
    const heightHint = String(Math.round(fromMeters(settings.defaultHeightM, hu) * 10) / 10);
    input("vHeight").placeholder = heightHint;
    input("sHeight").placeholder = heightHint;
    const syncShown = () => {
      const voice = MODES.find((m) => m.id === field("modulation").value)?.voice ?? false;
      for (const el of form.querySelectorAll<HTMLElement>("[data-show]")) {
        const w = el.dataset.show;
        el.hidden = w === "voice" ? !voice : w === "link" || w === "coverage" ? state.mode !== w : false;
      }
      for (const b of form.querySelectorAll<HTMLButtonElement>("[data-mode]")) b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode));
    };

    // The radios at both ends and the Settings that go with them; a reason in words when something's missing.
    const radios = (): (CotmRadios & { stations: CotmStation[] }) | string => {
      const s = getSettings();
      const freq = num(state.fields.freq);
      if (!(freq && freq > 0)) return "Enter the frequency.";
      const sens = num(state.fields.sens);
      if (sens === undefined) return "Enter the sensitivity.";
      const cable = s.cableLossDb + connectorsDb(s);
      const rxSens = deratedSensitivity(sens) + qualityAllowanceDb(state.fields.modulation, state.fields.voiceQuality);
      const end = (power: string, gain: string) => {
        const w = num(power);
        return { txPowerDbm: wattsToDbm(w && w > 0 ? w : 0.001), gainDbi: num(gain) ?? s.antennaGainDbi, cableLossDb: cable, sensitivityDbm: rxSens };
      };
      const h = (v: string) => {
        const x = num(v);
        return x !== undefined && x >= 0 ? toMeters(x, hu) : s.defaultHeightM;
      };
      const env = s.environment === AUTO_ENVIRONMENT ? fallbackEnvironment() : findEnvironment(s.environment);
      return {
        freqHz: freq * 1e6,
        vehicle: end(state.fields.vPower, state.fields.vGain),
        station: end(state.fields.sPower, state.fields.sGain),
        vehicleHeightM: h(state.fields.vHeight),
        stationHeightM: h(state.fields.sHeight),
        // Each station's own power, gain or height where it has one.
        stations: state.stations.map((st) => ({
          lat: st.lat,
          lon: st.lon,
          radio: st.power || st.gain ? end(st.power || state.fields.sPower, st.gain || state.fields.sGain) : undefined,
          heightM: st.height ? h(st.height) : undefined,
        })),
        fadeMarginDb: s.fadeMarginDb,
        environment: withTreeHeight(env, s.treeHeightM),
        model: readModel(form),
        k: globalK(),
      };
    };

    // ---- Map ----
    const qualityColor = (q: string) => cssColor(q === "good" ? "--good" : q === "marginal" ? "--warning" : "--critical");
    const rgb = (c: number[]) => `rgb(${c[0]},${c[1]},${c[2]})`;
    const dotIcon = L.divIcon({ className: "route-dot", iconSize: [14, 14], iconAnchor: [7, 7] });
    // The start (a green flag) and end (a checkered flag), each standing on its route point.
    const checks = [0, 1, 2, 3, 4, 5].map((k) => `<rect x="${7 + (k % 3) * 4}" y="${3 + Math.floor(k / 3) * 4}" width="4" height="4" fill="${((k % 3) + Math.floor(k / 3)) % 2 ? "#fff" : "#0b0b0b"}"/>`).join("");
    const flagIcon = (which: "start" | "end") =>
      L.divIcon({
        className: `route-flag route-${which}`,
        html: `<svg viewBox="0 0 24 30" width="24" height="30" aria-hidden="true"><path d="M6 28V2" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/><path d="M6 28V2" stroke="#0b0b0b" stroke-width="2" stroke-linecap="round"/>${
          which === "start" ? '<path d="M7 3h13l-3.5 4.5L20 12H7z" fill="#1f9d55" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>' : `<rect x="7" y="3" width="12" height="8" fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>${checks}`
        }</svg><span>${which === "start" ? "Start" : "End"}</span>`,
        iconSize: [24, 30],
        iconAnchor: [6, 28],
      });
    // Sized by its label in CSS (a null size lets Leaflet leave it to the stylesheet).
    const cpIcon = (label: string) => L.divIcon({ className: "cp-pin", html: `<span>${escapeHtml(label)}</span>`, iconSize: null as unknown as L.PointExpression });

    // Redraws the route (colored by the link when there are results), its points, the checkpoints and the site.
    const drawMap = () => {
      if (!map) return;
      layers?.remove();
      layers = L.layerGroup().addTo(map);
      clearControl?.setVisible(state.route.length > 0 || state.checkpoints.length > 0 || state.stations.length > 0);
      const pts = state.route.map((p) => [p.lat, p.lon] as [number, number]);
      if (linkSteps && state.mode === "link") {
        for (const run of routeRuns(linkSteps)) {
          const seg = linkSteps.slice(run.from, run.to + 1).map((s) => [s.at.lat, s.at.lon] as [number, number]);
          const fail = run.quality === "fail";
          L.polyline(seg, { color: rgb(qualityColor(run.quality)), weight: fail ? 4 : 6, opacity: 0.95, dashArray: fail ? "2 8" : run.quality === "marginal" ? "10 6" : undefined, lineCap: "round" }).addTo(layers);
        }
      } else if (pts.length > 1) {
        L.polyline(pts, { color: rgb(cssColor("--accent")), weight: 5, opacity: 0.85 }).addTo(layers);
      }
      // Route points: drag to move. The start and end carry their own flags.
      const lastPt = state.route.length - 1;
      state.route.forEach((p, i) => {
        const end = i === 0 ? "start" : i === lastPt ? "end" : "";
        const m = L.marker([p.lat, p.lon], { icon: end ? flagIcon(end) : dotIcon, draggable: true, title: end === "start" ? "Start" : end === "end" ? "End" : `Point ${i + 1}`, keyboard: false, zIndexOffset: end ? 300 : 0 }).addTo(layers!);
        m.on("dragend", () => {
          const at = m.getLatLng();
          state.route[i] = { lat: at.lat, lon: at.lng };
          routeChanged();
        });
      });
      // Checkpoints: drag to move along the route; they snap back onto it.
      const cum = cumulative(state.route);
      state.checkpoints.forEach((c, i) => {
        const where = linkSteps && state.mode === "link" ? stepNear(projectOnRoute(state.route, c, cum).d) : undefined;
        const m = L.marker([c.lat, c.lon], { icon: cpIcon(cpName(i)), draggable: true, keyboard: false }).addTo(layers!);
        const via = where && state.stations.length > 1 ? ` via ${stName(where.station)}` : "";
        m.bindTooltip(`${escapeHtml(cpName(i))}${where ? `: ${QUALITY_WORDS[where.quality]}, ${dbText(where.marginDb)}${escapeHtml(via)}` : ""}${c.note ? `<br>${escapeHtml(c.note)}` : ""}`, { direction: "top", offset: [12, -4] });
        m.on("click", () => openCheckpointEditor(i, m));
        m.on("dragend", () => {
          const at = projectOnRoute(state.route, { lat: m.getLatLng().lat, lon: m.getLatLng().lng });
          state.checkpoints[i] = { ...c, lat: at.at.lat, lon: at.at.lon };
          checkpointsChanged();
        });
      });
      if (state.mode === "link") {
        state.stations.forEach((st, i) => {
          const m = L.marker([st.lat, st.lon], { icon: radioMarker(stLetter(i)), draggable: true }).addTo(layers!);
          m.bindTooltip(escapeHtml(stName(i)), { direction: "top", offset: [0, -30] });
          m.on("click", () => openStationEditor(i, m));
          m.on("dragend", () => {
            state.stations[i] = { ...st, lat: m.getLatLng().lat, lon: m.getLatLng().lng };
            stationsChanged();
          });
        });
      }
      drawSpot();
    };

    const fitAll = (m: L.Map) => {
      const pts = [...state.route, ...(state.mode === "link" ? state.stations : [])];
      if (pts.length > 1) m.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lon] as [number, number])), { padding: [40, 40], maxZoom: 14 });
      else if (pts.length === 1) m.setView([pts[0].lat, pts[0].lon], 13);
      else showDefaultView(m);
    };

    const setTool = (t: typeof tool) => {
      tool = tool === t ? "" : t;
      const label: Record<string, string> = { draw: "Tap the map to add route points. Tap Draw route again when done.", cp: "Tap on the route to add a checkpoint.", site: "Tap the map to place the station." };
      hint(label[tool] ?? "");
      for (const [action, which] of [["draw", "draw"], ["addCp", "cp"], ["placeSite", "site"]] as const) {
        const b = form.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
        b.setAttribute("aria-pressed", String(tool === which));
      }
      form.querySelector<HTMLElement>('[data-action="draw"] span')!.textContent = tool === "draw" ? "Done" : "Draw route";
      out("map").classList.toggle("placing", !!tool);
      view3d?.refresh();
    };

    const initMap = () => {
      if (map || !form.isConnected) return;
      map = createMap(out("map"), fitAll, { taskbar: true });
      map.attributionControl.addAttribution(DATA_ATTRIBUTION);
      clearControl = addClearControl(map, "the route", () => {
        state.route = [];
        state.checkpoints = [];
        state.stations = [];
        routeChanged();
        renderStations();
      }, () => "Clear the route, checkpoints and stations");
      map.on("click", (e: L.LeafletMouseEvent) => tapAt({ lat: e.latlng.lat, lon: e.latlng.lng }));
      view3d = add3DControl(map, scene3d);
      fitAll(map);
      drawMap();
    };
    // A tap on the 2D or 3D map: add a route point, a checkpoint, or a station, by the tool that's on.
    const tapAt = (p: LatLon) => placeAt(tool, p);
    // Adds a route point, a checkpoint (moved onto the route) or a station at p.
    const placeAt = (kind: typeof tool, p: LatLon) => {
        if (kind === "draw") {
          if (state.route.length >= MAX_ROUTE_POINTS) return hint(`Up to ${MAX_ROUTE_POINTS} route points.`);
          state.route.push(p);
          routeChanged();
        } else if (kind === "cp") {
          if (state.route.length < 2) return hint("Draw the route first.");
          if (state.checkpoints.length >= MAX_CHECKPOINTS) return hint(`Up to ${MAX_CHECKPOINTS} checkpoints.`);
          const at = projectOnRoute(state.route, p);
          state.checkpoints.push({ name: "", lat: at.at.lat, lon: at.at.lon });
          setTool("");
          checkpointsChanged();
        } else if (kind === "site") {
          if (state.stations.length >= MAX_STATIONS) return hint(`Up to ${MAX_STATIONS} stations.`);
          state.stations.push({ name: "", ...p });
          setTool("");
          stationsChanged();
        }
    };
    const waitForPage = () => (form.isConnected ? initMap() : setTimeout(waitForPage, 50));
    waitForPage();
    // A checkpoint or station typed in by location, for when tapping the map isn't practical.
    for (const box of form.querySelectorAll<HTMLInputElement>("input[data-at]")) {
      box.addEventListener("change", (e) => {
        e.stopPropagation();
        const text = box.value.trim();
        if (!text) return;
        const p = parseCoordinates(text);
        if (!p) return hint("That location wasn't understood. Use decimal degrees like 35.22710, -80.84310, or MGRS.");
        box.value = "";
        hint("");
        placeAt(box.dataset.at as typeof tool, p);
      });
      box.addEventListener("input", (e) => e.stopPropagation());
    }

    // ---- Editors: tap a station or checkpoint to rename or set it up ----
    // A small form in a popup at the marker: fields, Apply, and a two-tap Delete.
    const openEditor = (m: L.Marker, title: string, sub: string, fields: EditField[], onApply: (v: Record<string, string>) => void, onDelete: () => void) => {
      if (!map) return;
      const box = document.createElement("form");
      box.className = "map-editor";
      box.innerHTML = `<h3>${escapeHtml(title)}</h3>${sub ? `<p class="note">${sub}</p>` : ""}${fields
        .map((f) => `<label>${f.label}<span class="input-unit"><input data-key="${f.key}" type="${f.type === "number" ? "number" : "text"}" ${f.type === "number" ? 'inputmode="decimal" step="any"' : 'autocomplete="off" maxlength="' + (f.key === "note" ? 120 : 40) + '"'} placeholder="${escapeHtml(f.placeholder ?? "")}" value="${escapeHtml(f.value)}" />${f.unit ? `<span class="unit">${f.unit}</span>` : ""}</span></label>`)
        .join("")}<div class="map-editor-row"><button type="submit">Apply</button><button type="button" class="secondary danger-link" data-del>Delete</button></div>`;
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.disableScrollPropagation(box);
      // Keep it clear of the side panes floating over the map, and of the map's bottom bar.
      const mapBox = out("map").getBoundingClientRect();
      const over = (sel: string) => {
        const r = form.querySelector(sel)?.getBoundingClientRect();
        return r && r.width && r.height && r.left < mapBox.right && r.right > mapBox.left && r.top < mapBox.bottom ? r : undefined;
      };
      const left = over(".lb-left");
      const right = over(".lb-right");
      const popup = L.popup({
        className: "map-editor-popup",
        offset: [0, -26],
        maxWidth: 280,
        minWidth: 220,
        autoPanPaddingTopLeft: [left ? Math.max(24, left.right - mapBox.left + 16) : 24, 24],
        autoPanPaddingBottomRight: [right ? Math.max(24, mapBox.right - right.left + 16) : 24, 90],
      }).setLatLng(m.getLatLng()).setContent(box).openOn(map);
      box.addEventListener("submit", (e) => {
        e.preventDefault();
        const values: Record<string, string> = {};
        for (const input of box.querySelectorAll<HTMLInputElement>("[data-key]")) values[input.dataset.key!] = input.value.trim();
        map?.closePopup(popup);
        onApply(values);
      });
      // Typing in the form shouldn't reach the page's own field handlers.
      for (const type of ["input", "change"]) box.addEventListener(type, (e) => e.stopPropagation());
      twoTap(box.querySelector<HTMLButtonElement>("[data-del]")!, "Tap again to delete", () => {
        map?.closePopup(popup);
        onDelete();
      });
      setTimeout(() => box.querySelector<HTMLInputElement>("input")?.focus(), 50);
    };
    // A station's fields: its name, then its own radio, blank for the Stations pane's.
    const stationFields = (i: number): EditField[] => {
      const st = state.stations[i];
      const s = getSettings();
      const shared = (v: string, fallback: string) => v || fallback;
      return [
        { key: "name", label: "Name", value: st.name, type: "text", placeholder: `Station ${stLetter(i)}` },
        { key: "power", label: "Power", value: st.power ?? "", unit: "W", type: "number", placeholder: shared(state.fields.sPower, "50") },
        { key: "gain", label: "Antenna gain", value: st.gain ?? "", unit: "dBi", type: "number", placeholder: shared(state.fields.sGain, String(s.antennaGainDbi)) },
        { key: "height", label: "Antenna height", value: st.height ?? "", unit: hu, type: "number", placeholder: shared(state.fields.sHeight, String(Math.round(fromMeters(s.defaultHeightM, hu) * 10) / 10)) },
      ];
    };
    const applyStation = (i: number, v: Record<string, string>) => {
      const st = state.stations[i];
      if (!st) return;
      if (v.name !== undefined) st.name = v.name.slice(0, 40);
      for (const k of ["power", "gain", "height"] as const) {
        if (v[k] === undefined) continue;
        const x = num(v[k]);
        // Blank, or a value that makes no sense, goes back to the shared one.
        if (x === undefined || ((k === "power" || k === "height") && x < 0)) delete st[k];
        else st[k] = String(x);
      }
      stationsChanged();
    };
    const openStationEditor = (i: number, m: L.Marker) =>
      openEditor(m, stName(i), "Blank fields use the Stations pane.", stationFields(i), (v) => applyStation(i, v), () => {
        state.stations.splice(i, 1);
        stationsChanged();
      });
    const checkpointFields = (i: number): EditField[] => [
      { key: "name", label: "Name", value: state.checkpoints[i].name, type: "text", placeholder: `CP${i + 1}` },
      { key: "note", label: "Note", value: state.checkpoints[i].note ?? "", type: "text", placeholder: "Optional" },
    ];
    // Only the fields given change: the 3D editor sends just what was edited.
    const applyCheckpoint = (i: number, v: Record<string, string>) => {
      const c = state.checkpoints[i];
      if (!c) return;
      if (v.name !== undefined) c.name = v.name.slice(0, 40);
      if (v.note !== undefined) {
        if (v.note) c.note = v.note.slice(0, 120);
        else delete c.note;
      }
      save();
      renderCheckpoints();
      drawMap();
      renderResults();
    };
    const openCheckpointEditor = (i: number, m: L.Marker) => {
      const c = state.checkpoints[i];
      const d = projectOnRoute(state.route, c).d;
      const where = linkSteps && state.mode === "link" ? stepNear(d) : undefined;
      const sub = `${distText(d)} along the route${where ? ` · ${escapeHtml(heardText(where))}` : ""}`;
      openEditor(m, cpName(i), sub, checkpointFields(i), (v) => applyCheckpoint(i, v), () => {
        state.checkpoints.splice(i, 1);
        checkpointsChanged();
      });
    };

    // ---- Route and checkpoints panes ----
    const renderRouteInfo = () => {
      const len = routeLengthM(state.route);
      out("routeInfo").textContent = state.route.length ? `${distText(len)} · ${state.route.length} ${state.route.length === 1 ? "point" : "points"}` : "No route yet. Draw one on the map or import a file.";
      form.querySelector<HTMLButtonElement>('[data-action="undo"]')!.disabled = !state.route.length;
    };
    // Checkpoints in route order, so CP1 is the first one you reach.
    const sortCheckpoints = () => {
      const cum = cumulative(state.route);
      state.checkpoints.sort((a, b) => projectOnRoute(state.route, a, cum).d - projectOnRoute(state.route, b, cum).d);
    };
    const renderCheckpoints = () => {
      const cum = cumulative(state.route);
      out("cps").innerHTML = state.checkpoints.length
        ? state.checkpoints
            .map((c, i) => `<li data-cp="${i}"><span class="cp-badge">CP${i + 1}</span><input data-cpf="name" type="text" maxlength="40" placeholder="CP${i + 1}" aria-label="Checkpoint ${i + 1} name" value="${escapeHtml(c.name)}" /><span class="cp-dist">${distText(projectOnRoute(state.route, c, cum).d)}</span><button type="button" class="secondary icon-btn" data-action="delCp" aria-label="Delete checkpoint ${i + 1}">${rfIcon("close")}</button></li>`)
            .join("")
        : '<li class="note">None yet.</li>';
      form.querySelector<HTMLButtonElement>('[data-action="addCp"]')!.disabled = state.route.length < 2 || state.checkpoints.length >= MAX_CHECKPOINTS;
    };
    out("cps").addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement;
      const i = Number(el.closest<HTMLElement>("[data-cp]")?.dataset.cp);
      if (!state.checkpoints[i]) return;
      state.checkpoints[i].name = el.value.slice(0, 40);
      save();
      drawMap();
      renderResults();
    });
    out("cps").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action="delCp"]');
      if (!b) return;
      state.checkpoints.splice(Number(b.closest<HTMLElement>("[data-cp]")!.dataset.cp), 1);
      checkpointsChanged();
    });

    const renderStations = () => {
      out("stations").innerHTML = state.stations.length
        ? state.stations
            .map((st, i) => `<li data-st="${i}"><span class="cp-badge">${stLetter(i)}</span><input type="text" maxlength="40" placeholder="Station ${stLetter(i)}" aria-label="Station ${stLetter(i)} name" value="${escapeHtml(st.name)}" />${st.power || st.gain || st.height ? '<span class="cp-dist">Own radio</span>' : ""}<button type="button" class="secondary icon-btn" data-action="delSt" aria-label="Delete station ${stLetter(i)}">${rfIcon("close")}</button></li>`)
            .join("")
        : '<li class="note">None yet.</li>';
      form.querySelector<HTMLButtonElement>('[data-action="placeSite"]')!.disabled = state.stations.length >= MAX_STATIONS;
    };
    out("stations").addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement;
      const i = Number(el.closest<HTMLElement>("[data-st]")?.dataset.st);
      if (!state.stations[i]) return;
      state.stations[i].name = el.value.slice(0, 40);
      save();
      drawMap();
      renderResults();
    });
    out("stations").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action="delSt"]');
      if (!b) return;
      state.stations.splice(Number(b.closest<HTMLElement>("[data-st]")!.dataset.st), 1);
      stationsChanged();
    });
    const stationsChanged = () => {
      resultsStale();
      save();
      renderStations();
      drawMap();
    };

    // ---- Routes in the plan: saved with the Net Planner's plan, so they're shared with it ----
    const planRoutes = () => loadPlan(localStorage).routes;
    const writeRoutes = (routes: PlanRoute[]) => {
      const p = loadPlan(localStorage);
      p.routes = routes;
      if (savePlan(localStorage, p)) return true;
      hint("This browser wouldn't save the route.");
      return false;
    };
    const renderSaved = () => {
      const saved = planRoutes();
      out("savedHead").hidden = !saved.length;
      out("saved").innerHTML = saved
        .map((r) => `<li data-saved="${r.id}"><button type="button" class="saved-load" data-action="loadRoute"><span class="saved-name">${escapeHtml(r.name)}</span><span class="cp-dist">${distText(routeLengthM(r.points))}${r.checkpoints.length ? ` · ${r.checkpoints.length} CP` : ""}</span></button><button type="button" class="secondary icon-btn" data-action="delRoute" aria-label="Delete ${escapeHtml(r.name)}">${rfIcon("close")}</button></li>`)
        .join("");
      for (const b of out("saved").querySelectorAll<HTMLButtonElement>('[data-action="delRoute"]')) {
        const id = b.closest<HTMLElement>("[data-saved]")!.dataset.saved;
        twoTap(b, "Tap again to delete", () => {
          writeRoutes(planRoutes().filter((r) => r.id !== id));
          renderSaved();
        });
      }
      form.querySelector<HTMLButtonElement>('[data-action="saveRoute"]')!.disabled = state.route.length < 2;
    };
    form.querySelector('[data-action="saveRoute"]')!.addEventListener("click", () => {
      if (state.route.length < 2) return hint("Draw or import a route first.");
      const saved = planRoutes();
      const box = out("saveName") as HTMLInputElement;
      const name = box.value.trim().slice(0, 40) || `Route ${saved.length + 1}`;
      const old = saved.find((r) => r.name.toLowerCase() === name.toLowerCase());
      if (!old && saved.length >= MAX_ROUTES) return hint(`The plan holds up to ${MAX_ROUTES} routes. Delete one first.`);
      const route: PlanRoute = { id: old?.id ?? newId(), name, points: state.route.map((p) => ({ ...p })), checkpoints: state.checkpoints.map((c) => ({ ...c })) };
      if (!writeRoutes(old ? saved.map((r) => (r === old ? route : r)) : [...saved, route])) return;
      box.value = name;
      renderSaved();
      hint(`${old ? "Updated" : "Saved"} "${name}" in the plan${state.checkpoints.length ? ` with ${state.checkpoints.length} ${state.checkpoints.length === 1 ? "checkpoint" : "checkpoints"}` : ""}.`);
    });
    out("saved").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action="loadRoute"]');
      if (!b) return;
      const r = planRoutes().find((x) => x.id === b.closest<HTMLElement>("[data-saved]")!.dataset.saved);
      if (!r) return;
      state.route = r.points.map((p) => ({ ...p }));
      state.checkpoints = r.checkpoints.map((c) => ({ ...c }));
      (out("saveName") as HTMLInputElement).value = r.name;
      setTool("");
      routeChanged();
      if (map) fitAll(map);
      hint(`Loaded "${r.name}".`);
    });

    // ---- Stations and radio from a Net Planner net ----
    const fromPlan = out("fromPlan") as HTMLSelectElement;
    const renderFromPlan = () => {
      const p = loadPlan(localStorage);
      const nets = p.nets.filter((n) => n.members.length && n.channel !== "satcom");
      fromPlan.innerHTML = `<option value="">${nets.length || p.sites.length ? "Pick a net" : "No plan yet"}</option>${nets
        .map((n, i) => `<option value="${n.id}">${escapeHtml(n.name || `Net ${i + 1}`)}${n.freq ? ` · ${escapeHtml(n.freq)} MHz` : ""} · ${n.members.length} ${n.members.length === 1 ? "station" : "stations"}</option>`)
        .join("")}${p.sites.length ? '<option value="*">Every plan site</option>' : ""}`;
      fromPlan.disabled = !nets.length && !p.sites.length;
    };
    // The Net Planner may have changed since this page opened.
    fromPlan.addEventListener("focus", renderFromPlan);
    fromPlan.addEventListener("pointerdown", renderFromPlan);
    fromPlan.addEventListener("change", () => {
      const p = loadPlan(localStorage);
      const pick = fromPlan.value;
      fromPlan.value = "";
      if (!pick) return;
      const net = p.nets.find((n) => n.id === pick);
      const sites = net ? net.members.map((id) => p.sites.find((s) => s.id === id)).filter((s) => !!s) : p.sites;
      // A plan height is in the plan's unit; stations here use the Settings unit.
      const height = (v: string | undefined) => {
        const x = num(v ?? "");
        if (x === undefined) return undefined;
        const m = p.heightUnit === "m" ? x : x * 0.3048;
        return String(Math.round(fromMeters(m, hu) * 10) / 10);
      };
      state.stations = sites.slice(0, MAX_STATIONS).map((s) => {
        const h = height(net ? s.heights[net.id] : Object.values(s.heights)[0]);
        return { name: s.name || `Site ${p.sites.indexOf(s) + 1}`, lat: s.lat, lon: s.lon, ...(h ? { height: h } : {}) };
      });
      if (net) {
        // The net's radio for both ends; the vehicle's antenna gain stays as set.
        const f = state.fields;
        if (net.freq) f.freq = net.freq;
        if (MODES.some((m) => m.id === net.mode)) f.modulation = net.mode;
        f.voiceQuality = net.voiceQuality === "clear" ? "clear" : "readable";
        if (net.sens) f.sens = net.sens;
        if (net.power) f.sPower = f.vPower = net.power;
        f.sGain = net.gain;
        for (const [k, v] of Object.entries(f)) field(k).value = v;
        syncShown();
      }
      if (state.mode !== "link") {
        state.mode = "link";
        syncShown();
      }
      save();
      stationsChanged();
      if (map) fitAll(map);
      const skipped = sites.length - state.stations.length;
      hint(`${state.stations.length} ${state.stations.length === 1 ? "station" : "stations"}${net ? ` and the radio from ${net.name || "the net"}` : " from the plan"}.${skipped > 0 ? ` Up to ${MAX_STATIONS} stations; ${skipped} left out.` : ""}`);
    });

    const routeChanged = () => {
      sortCheckpoints();
      resultsStale();
      save();
      renderRouteInfo();
      renderCheckpoints();
      renderSaved();
      drawMap();
    };
    const checkpointsChanged = () => {
      sortCheckpoints();
      // Coverage spots include the checkpoints, so they need working out again.
      if (state.mode === "coverage") resultsStale();
      save();
      renderCheckpoints();
      drawMap();
      renderResults();
    };

    form.querySelector('[data-action="draw"]')!.addEventListener("click", () => setTool("draw"));
    form.querySelector('[data-action="addCp"]')!.addEventListener("click", () => setTool("cp"));
    form.querySelector('[data-action="placeSite"]')!.addEventListener("click", () => setTool("site"));
    form.querySelector('[data-action="undo"]')!.addEventListener("click", () => {
      state.route.pop();
      routeChanged();
    });
    twoTap(form.querySelector<HTMLButtonElement>('[data-action="clearRoute"]')!, "Tap again to clear the route", () => {
      state.route = [];
      state.checkpoints = [];
      setTool("");
      routeChanged();
    });
    const picker = out("picker") as HTMLInputElement;
    form.querySelector('[data-action="import"]')!.addEventListener("click", () => {
      picker.value = "";
      picker.click();
    });
    picker.addEventListener("change", async () => {
      const file = picker.files?.[0];
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) return hint("That file is over 20 MB, too large to import.");
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const { lines, points } = await importRoute(file.name, bytes);
        if (!lines.length) return hint(await emptyImportText(file.name, bytes, "route"));
        // The longest line is the route; the file's named points near it become checkpoints.
        const line = lines.reduce((a, b) => (routeLengthM(b.points) > routeLengthM(a.points) ? b : a));
        state.route = line.points.slice(0, MAX_ROUTE_POINTS);
        const cum = cumulative(state.route);
        state.checkpoints = points
          .map((p) => ({ p, at: projectOnRoute(state.route, p, cum) }))
          .filter((x) => x.at.offM <= NEAR_ROUTE_M)
          .slice(0, MAX_CHECKPOINTS)
          .map((x) => ({ name: x.p.name, lat: x.at.at.lat, lon: x.at.at.lon }));
        setTool("");
        routeChanged();
        if (map) fitAll(map);
        hint(`Imported ${line.name ? `"${line.name}"` : "the route"}${state.checkpoints.length ? ` with ${state.checkpoints.length} ${state.checkpoints.length === 1 ? "checkpoint" : "checkpoints"}` : ""}.`);
      } catch {
        hint("That file couldn't be read. It may be damaged or cut off.");
      }
    });

    // ---- Analysis ----
    const QUALITY_WORDS: Record<string, string> = { good: "Good", marginal: "Marginal", fail: "No link" };
    const stepNear = (d: number) => linkSteps?.reduce((a, b) => (Math.abs(b.d - d) < Math.abs(a.d - d) ? b : a));
    const status = (t: string) => {
      out("status").textContent = t;
      view3d?.refresh();
    };
    const stopPlay = () => {
      if (playing !== undefined) clearInterval(playing);
      playing = undefined;
      const b = form.querySelector('[data-action="play"]');
      if (b) b.innerHTML = `${rfIcon("chevronRight")}Play`;
      view3d?.refresh();
    };
    // Results no longer match the inputs.
    const resultsStale = () => {
      running?.abort();
      stopPlay();
      linkSteps = undefined;
      spots = [];
      spotIndex = 0;
      renderResults();
    };

    const radiusM = () => {
      const r = num(state.fields.radius);
      return toMeters(r && r > 0 ? r : 10, du === "km" ? "km" : "mi");
    };

    // Loads the terrain tiles covering every point given, out to an extra radius.
    const loadTerrain = async (pts: LatLon[], extraM: number, signal: AbortSignal) => {
      const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
      const lon = pts.reduce((s, p) => s + p.lon, 0) / pts.length;
      const center = { lat, lon };
      const r = Math.max(...pts.map((p) => distanceBetweenM(center, p))) + extraM + 500;
      const z = chooseZoom(center, r, 64);
      const tiles = tilesCovering(center, r, z);
      const grid = new ElevationGrid(z);
      status(`Loading terrain 0 of ${tiles.length}…`);
      await loadTiles(tiles, grid, { signal, onProgress: (done, total) => status(`Loading terrain ${done} of ${total}…`) });
      return grid;
    };

    const run = async () => {
      const r = radios();
      if (typeof r === "string") return status(r);
      if (state.route.length < 2) return status("Draw or import a route first.");
      if (state.mode === "link" && !state.stations.length) return status("Add a station on the map.");
      if (state.mode === "coverage" && !(radiusM() >= 500 && radiusM() <= 80_000)) return status("Pick a radius between 0.5 and 80 km (50 mi).");
      // Terrain for the whole area loads at once, so keep it to a region.
      const pts = [...state.route, ...(state.mode === "link" ? state.stations : [])];
      const mid = { lat: pts.reduce((t, p) => t + p.lat, 0) / pts.length, lon: pts.reduce((t, p) => t + p.lon, 0) / pts.length };
      if (Math.max(...pts.map((p) => distanceBetweenM(mid, p))) > 150_000) return status("Too spread out for one run: keep the route and stations within about 300 km (185 mi).");
      running?.abort();
      stopPlay();
      const controller = new AbortController();
      running = controller;
      const len = routeLengthM(state.route);
      try {
        if (state.mode === "link") {
          const stations = r.stations;
          const grid = await loadTerrain([...state.route, ...stations], 0, controller.signal);
          if (controller.signal.aborted) return;
          status("Checking the route…");
          await new Promise((res) => setTimeout(res, 20));
          // About 200 steps along the route, never closer than 50 m.
          const steps = sampleRoute(state.route, Math.max(50, len / 200));
          const elevations = (a: LatLon, b: LatLon) => samplePath(a, b, sampleCount(distanceBetweenM(a, b))).map((p) => Math.max(0, grid.sample(p)));
          linkSteps = routeLink(steps, stations, r, elevations);
        } else {
          const rad = radiusM();
          const grid = await loadTerrain(state.route, rad, controller.signal);
          if (controller.signal.aborted) return;
          const cum = cumulative(state.route);
          const cpD = state.checkpoints.map((c) => projectOnRoute(state.route, c, cum).d);
          const at = coveragePositions(state.route, cpD);
          spots = [];
          spotIndex = 0;
          // Every spot's path loss in the background at once; shown in order as each finishes.
          const pending = at.map((d) => {
            const spot = spotSamples(pointAlong(state.route, d, cum), rad, DETAIL, (p) => grid.sample(p), r);
            return pathLossInBackground(spot.samples, r.freqHz, spot.txHeightM, spot.rxHeightM, spot.model, controller.signal).then((loss) => spotMargins(d, spot.samples, loss, r));
          });
          // Stopped runs reject; nothing waits on those.
          for (const p of pending) p.catch(() => {});
          for (let i = 0; i < at.length; i++) {
            if (controller.signal.aborted) return;
            status(`Working out coverage ${i + 1} of ${at.length}…`);
            spots.push(await pending[i]);
            if (controller.signal.aborted) return;
            if (i === 0) renderResults();
            else updateSlider();
          }
        }
        status("");
        renderResults();
        drawMap();
      } catch (err) {
        if (controller.signal.aborted) return;
        status(loadErrorText(err, "this route's terrain"));
      }
    };
    form.querySelector('[data-action="run"]')!.addEventListener("click", () => void run());

    // ---- Coverage spot: the vehicle and its shading at the slider's spot ----
    const spotLabel = (s: CoverageSpot) => {
      const cum = cumulative(state.route);
      const i = state.checkpoints.findIndex((c) => Math.abs(projectOnRoute(state.route, c, cum).d - s.d) < 2);
      const len = routeLengthM(state.route);
      const where = i >= 0 ? cpName(i) : s.d < 1 ? "Start" : Math.abs(s.d - len) < 2 ? "End" : "";
      return `${where ? `${escapeHtml(where)} · ` : ""}${distText(s.d)}`;
    };
    // Share of the circle that keeps the fade margin.
    const goodShare = (s: CoverageSpot) => {
      const fade = getSettings().fadeMarginDb;
      let good = 0;
      let all = 0;
      for (const row of s.margins) for (let k = 1; k < row.length; k++) {
        all += k;
        if (row[k] >= fade) good += k;
      }
      return all ? good / all : 0;
    };
    const drawSpot = () => {
      overlay?.remove();
      overlay = undefined;
      overlay3d = undefined;
      vehicle?.remove();
      vehicle = undefined;
      spotLines?.remove();
      spotLines = undefined;
      if (map && state.mode === "link" && linkSteps?.length) drawLinkSpot(map, linkSteps);
      if (!map || state.mode !== "coverage" || !spots.length) return void view3d?.refresh();
      const s = spots[Math.min(spotIndex, spots.length - 1)];
      const site = s.samples.site;
      const r = s.samples.radiusM;
      const mPerDegLat = (Math.PI / 180) * EARTH_RADIUS_M;
      const mPerDegLon = mPerDegLat * Math.cos((site.lat * Math.PI) / 180);
      const dLat = r / mPerDegLat;
      const dLon = r / mPerDegLon;
      const size = 320;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d")!;
      const img = ctx.createImageData(size, size);
      const fade = getSettings().fadeMarginDb;
      const good = cssColor("--good");
      const marginal = cssColor("--warning");
      for (let j = 0; j < size; j++) {
        const y = r - ((j + 0.5) / size) * 2 * r;
        for (let i = 0; i < size; i++) {
          const x = ((i + 0.5) / size) * 2 * r - r;
          const d = Math.hypot(x, y);
          if (d > r) continue;
          const m = marginAt(s.samples, s.margins, (Math.atan2(x, y) * 180) / Math.PI, d);
          if (!(m >= 0)) continue;
          const [c, a] = m >= fade + 10 ? [good, 165] : m >= fade ? [good, 105] : [marginal, 120];
          const o = (j * size + i) * 4;
          img.data[o] = c[0];
          img.data[o + 1] = c[1];
          img.data[o + 2] = c[2];
          img.data[o + 3] = a;
        }
      }
      ctx.putImageData(img, 0, 0);
      const url = canvas.toDataURL();
      overlay3d = { url, bounds: { north: site.lat + dLat, south: site.lat - dLat, east: site.lon + dLon, west: site.lon - dLon } };
      overlay = L.imageOverlay(url, [
        [site.lat - dLat, site.lon - dLon],
        [site.lat + dLat, site.lon + dLon],
      ], { interactive: false, className: "coverage-overlay" }).addTo(map);
      vehicle = L.marker([site.lat, site.lon], { icon: radioMarker("TX"), interactive: false }).addTo(map);
      view3d?.refresh();
    };
    // Link: the vehicle at the slider's step, with a line to each station that hears it there.
    const drawLinkSpot = (m: L.Map, steps: RouteStep[]) => {
      const s = steps[Math.min(spotIndex, steps.length - 1)];
      const fade = getSettings().fadeMarginDb;
      spotLines = L.layerGroup().addTo(m);
      for (const i of hearingStations(s, fade)) {
        const st = state.stations[i];
        if (!st) continue;
        const q = linkQuality(s.margins[i], fade);
        L.polyline([[s.at.lat, s.at.lon], [st.lat, st.lon]], { color: rgb(qualityColor(q)), weight: 3, opacity: 0.95, dashArray: q === "marginal" ? "8 6" : undefined, interactive: false }).addTo(spotLines);
      }
      vehicle = L.marker([s.at.lat, s.at.lon], { icon: radioMarker("TX"), interactive: false, zIndexOffset: 500 }).addTo(m);
    };
    // How many spots the slider steps through: route steps for Link, coverage spots for Coverage.
    const spotCount = () => (state.mode === "link" ? linkSteps?.length ?? 0 : spots.length);
    // Where a route step is, naming a checkpoint when one is closer than the next step.
    const stepLabel = (s: RouteStep) => {
      const cum = cumulative(state.route);
      const half = linkSteps && linkSteps.length > 1 ? (linkSteps[1].d - linkSteps[0].d) / 2 : 1;
      const i = state.checkpoints.findIndex((c) => Math.abs(projectOnRoute(state.route, c, cum).d - s.d) <= half);
      const len = routeLengthM(state.route);
      const where = i >= 0 ? cpName(i) : s.d < 1 ? "Start" : Math.abs(s.d - len) < 2 ? "End" : "";
      return `${where ? `${escapeHtml(where)} · ` : ""}${distText(s.d)}`;
    };
    const heardText = (s: RouteStep) => {
      const fade = getSettings().fadeMarginDb;
      const who = hearingStations(s, fade).sort((a, b) => s.margins[b] - s.margins[a]);
      return who.length ? `Heard by ${who.map((i) => `${stName(i)} (${dbText(s.margins[i])})`).join(", ")}` : "No station hears it here";
    };
    const updateSlider = () => {
      const slider = form.querySelector<HTMLInputElement>('[data-out="slider"]');
      if (!slider) return;
      slider.max = String(Math.max(0, spotCount() - 1));
      slider.value = String(spotIndex);
      if (state.mode === "link") {
        const s = linkSteps?.[spotIndex];
        if (!s) return;
        out("spotWhere").innerHTML = stepLabel(s);
        out("spotShare").textContent = heardText(s);
        for (const b of form.querySelectorAll<HTMLElement>("[data-run]")) {
          const on = spotIndex >= Number(b.dataset.from) && spotIndex <= Number(b.dataset.to);
          if (on) b.setAttribute("aria-current", "true");
          else b.removeAttribute("aria-current");
        }
        return;
      }
      const s = spots[spotIndex];
      if (s) {
        out("spotWhere").innerHTML = spotLabel(s);
        out("spotShare").textContent = `${Math.round(goodShare(s) * 100)}% of ${distText(s.samples.radiusM)} radius good`;
      }
    };
    const spotControls = (label: string) => `
        <div class="spot-head"><span data-out="spotWhere"></span><span data-out="spotShare"></span></div>
        <div class="spot-row">
          <button type="button" class="secondary" data-action="play">${rfIcon("chevronRight")}Play</button>
          <input type="range" data-out="slider" min="0" max="0" step="1" value="0" aria-label="${label}" />
        </div>`;

    // What the 3D view says about the vehicle's spot, like the slider's heading.
    const stepNote = () => {
      if (state.mode === "link") {
        const s = linkSteps?.[spotIndex];
        return s ? `${distText(s.d)}: ${heardText(s)}` : "";
      }
      const s = spots[spotIndex];
      return s ? `${distText(s.d)}: ${Math.round(goodShare(s) * 100)}% of ${distText(s.samples.radiusM)} radius good` : "";
    };

    // ---- 3D view: the route on the terrain, the stations, and the vehicle at the slider's spot ----
    const scene3d = () => {
      const s = getSettings();
      const h = (v: string) => {
        const x = num(v);
        return x !== undefined && x >= 0 ? toMeters(x, hu) : s.defaultHeightM;
      };
      const fade = s.fadeMarginDb;
      const points: Point3D[] = [];
      const links: Link3D[] = [];
      let paths: { coords: LatLon[]; quality: "good" | "marginal" | "fail" | "plain" }[] = [{ coords: state.route, quality: "plain" }];
      let ring: { center: LatLon; radiusM: number } | undefined;
      if (state.mode === "link") {
        state.stations.forEach((st, i) => points.push({ lat: st.lat, lon: st.lon, label: stName(i), heightM: h(st.height || state.fields.sHeight), fields: stationFields(i) }));
        if (linkSteps?.length) {
          const steps = linkSteps;
          paths = routeRuns(steps).map((r) => ({ coords: steps.slice(r.from, r.to + 1).map((x) => x.at), quality: r.quality }));
          const step = steps[Math.min(spotIndex, steps.length - 1)];
          const v = points.length;
          points.push({ lat: step.at.lat, lon: step.at.lon, label: "Vehicle", heightM: h(state.fields.vHeight) });
          for (const i of hearingStations(step, fade)) links.push({ a: v, b: i, style: linkLineStyle(linkQuality(step.margins[i], fade), step.profiles[i]) });
        }
      } else if (spots.length) {
        const spot = spots[Math.min(spotIndex, spots.length - 1)];
        points.push({ ...spot.samples.site, label: "Vehicle", heightM: h(state.fields.vHeight) });
        ring = { center: spot.samples.site, radiusM: spot.samples.radiusM };
      }
      const results = spotCount() > 0;
      const tools = [
        { id: "draw", label: tool === "draw" ? "Done" : "Draw route", pressed: tool === "draw" },
        { id: "undo", label: "Undo point", disabled: !state.route.length },
        { id: "cp", label: "Add checkpoint", pressed: tool === "cp", disabled: state.route.length < 2 || state.checkpoints.length >= MAX_CHECKPOINTS },
        ...(state.mode === "link" ? [{ id: "site", label: "Add station", pressed: tool === "site", disabled: state.stations.length >= MAX_STATIONS }] : []),
        { id: "run", label: "Run analysis" },
        ...(results ? [{ id: "play", label: playing !== undefined ? "Stop" : "Play", pressed: playing !== undefined }] : []),
      ];
      const marks = [
        ...state.checkpoints.map((c, i) => ({ lat: c.lat, lon: c.lon, label: cpName(i), fields: checkpointFields(i) })),
        ...(state.route.length ? [{ ...state.route[0], label: "Start", kind: "start" as const }] : []),
        ...(state.route.length > 1 ? [{ ...state.route.at(-1)!, label: "End", kind: "end" as const }] : []),
      ];
      return {
        title: "COTM Planner",
        tools,
        toolNote: out("status").textContent || out("hint").textContent || (results ? stepNote() : "Draw a route here or on the 2D map, then Run analysis."),
        onTool: (id: string) => {
          if (id === "draw" || id === "cp" || id === "site") setTool(id);
          else if (id === "undo") {
            state.route.pop();
            routeChanged();
          } else if (id === "run") void run();
          else if (id === "play") togglePlay();
        },
        onMapClick: (p: LatLon) => tapAt(p),
        // Checkpoints come first among the ground labels.
        onEditMark: (i: number, values: Record<string, string>) => {
          if (state.checkpoints[i]) applyCheckpoint(i, values);
        },
        // A station's 3D editor: changes land as if made in its 2D editor.
        onEdit: (i: number, values: Record<string, string>) => {
          if (state.mode === "link" && state.stations[i]) applyStation(i, values);
        },
        marks,
        points,
        links,
        paths,
        ring,
        overlay: state.mode === "coverage" ? overlay3d : undefined,
        k: globalK(),
        // A station dragged in 3D moves just as if it were dragged on this map;
        // the vehicle snaps to the nearest spot on the route.
        onMove: (i: number, p: LatLon) => {
          if (state.mode === "link" && state.stations[i]) {
            state.stations[i] = { ...state.stations[i], lat: p.lat, lon: p.lon };
            return stationsChanged();
          }
          const d = projectOnRoute(state.route, p).d;
          const list: { d: number }[] = state.mode === "link" ? linkSteps ?? [] : spots;
          if (!list.length) return;
          stopPlay();
          spotIndex = list.reduce((best, x, k) => (Math.abs(x.d - d) < Math.abs(list[best].d - d) ? k : best), 0);
          updateSlider();
          drawSpot();
        },
      };
    };

    // ---- Results card ----
    const renderResults = () => {
      const el = out("results");
      if (state.mode === "link") {
        if (!linkSteps) {
          el.innerHTML = "";
          return;
        }
        const sh = routeShares(linkSteps);
        const pct = (v: number) => Math.round(v * 100);
        const firstDrop = linkSteps.find((s) => s.quality === "fail");
        const bar = (s: typeof sh, cls = "") =>
          `<div class="route-share${cls}" role="img" aria-label="Good ${pct(s.good)}%, marginal ${pct(s.marginal)}%, no link ${pct(s.fail)}% of the route">${(["good", "marginal", "fail"] as const).filter((q) => s[q] > 0).map((q) => `<span class="rs-seg rs-${q}" style="flex-grow:${s[q]}" title="${QUALITY_WORDS[q]}: ${pct(s[q])}%"></span>`).join("")}</div>`;
        const count = linkSteps[0].margins.length;
        // Stretches under a 25th of the route (or a few steps) fold into a neighbor.
        const stepM = linkSteps.length > 1 ? linkSteps[1].d - linkSteps[0].d : 0;
        const runs = hearingRuns(linkSteps, getSettings().fadeMarginDb, Math.max(linkSteps.at(-1)!.d / 25, stepM * 2.5));
        const fade = getSettings().fadeMarginDb;
        const each = count > 1
          ? `<p class="rs-label">Each station</p><ul class="rs-stations">${Array.from({ length: count }, (_, i) => {
              const s = routeShares(stationSpots(linkSteps!, i, fade));
              return `<li><span class="cp-badge">${stLetter(i)}</span><span class="rs-name">${escapeHtml(stName(i))}</span><span class="rs-pct">${pct(s.good)}% good</span>${bar(s, " small")}</li>`;
            }).join("")}</ul>`
          : "";
        el.innerHTML = `
          ${count > 1 ? '<p class="rs-label">Best station</p>' : ""}
          ${bar(sh)}
          <div class="rs-key">${(["good", "marginal", "fail"] as const).map((q) => `<span><i class="rs-${q}"></i>${QUALITY_WORDS[q]} ${pct(sh[q])}%</span>`).join("")}</div>
          <p class="rs-sub">${distText(linkSteps.at(-1)!.d)} route${firstDrop ? ` · first drop at ${distText(firstDrop.d)}` : " · no drops"}</p>
          <p class="rs-label">Vehicle</p>
          ${spotControls("Vehicle position along the route")}
          <p class="rs-label">Who hears the vehicle</p>
          <ol class="hear-list">${runs
            .map((run) => {
              const badges = [...run.stations.map((i) => ({ i, patchy: false })), ...run.patchy.map((i) => ({ i, patchy: true }))].sort((x, y) => x.i - y.i);
              const who = badges.length
                ? badges.map((x) => `<span class="cp-badge${x.patchy ? " patchy" : ""}" title="${escapeHtml(stName(x.i))}${x.patchy ? ", part of the way" : ""}">${stLetter(x.i)}</span>`).join("")
                : "";
              const none = !run.stations.length ? `<span class="hear-none${run.patchy.length ? " some" : ""}">${run.patchy.length ? "Patchy" : "None"}</span>` : "";
              return `<li><button type="button" data-run data-from="${run.from}" data-to="${run.to}"><span class="hear-range">${distText(run.fromD)} to ${distText(run.toD)}</span><span class="hear-st">${none}${who}</span></button></li>`;
            })
            .join("")}</ol>
          ${runs.some((r) => r.patchy.length) ? '<p class="rs-sub"><span class="cp-badge patchy">A</span> Outlined: heard only part of that stretch.</p>' : ""}
          ${each}`;
        updateSlider();
        return;
      }
      if (!spots.length) {
        el.innerHTML = "";
        return;
      }
      el.innerHTML = spotControls("Position along the route");
      updateSlider();
      drawSpot();
    };
    out("results").addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.out !== "slider") return;
      stopPlay();
      spotIndex = Number(el.value);
      updateSlider();
      drawSpot();
    });
    out("results").addEventListener("click", (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>("[data-run]");
      if (row) {
        stopPlay();
        spotIndex = Math.round((Number(row.dataset.from) + Number(row.dataset.to)) / 2);
        updateSlider();
        drawSpot();
        return;
      }
      if ((e.target as HTMLElement).closest('[data-action="play"]')) togglePlay();
    });
    // Play drives the vehicle along the route; Stop holds it where it is.
    const togglePlay = () => {
      const count = spotCount();
      if (!count) return;
      if (playing !== undefined) return stopPlay();
      if (spotIndex >= count - 1) spotIndex = 0;
      const b = form.querySelector('[data-action="play"]');
      if (b) b.innerHTML = `${rfIcon("close")}Stop`;
      // About a minute to drive the route in Link (some 200 steps); coverage spots are fewer and slower to read.
      playing = window.setInterval(() => {
        if (spotIndex >= spotCount() - 1) return stopPlay();
        spotIndex++;
        updateSlider();
        drawSpot();
      }, state.mode === "link" ? 300 : 1100);
      view3d?.refresh();
    };
    for (const type of ["input", "change"]) out("results").addEventListener(type, (e) => e.stopPropagation());

    // ---- Inputs ----
    form.addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement;
      if (!el.name || !(el.name in FIELD_DEFAULTS)) return;
      state.fields[el.name] = el.value.slice(0, 40);
      save();
      syncShown();
      resultsStale();
      drawMap();
    });
    for (const b of form.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
      b.addEventListener("click", () => {
        if (state.mode === b.dataset.mode) return;
        state.mode = b.dataset.mode as CotmState["mode"];
        resultsStale();
        save();
        syncShown();
        drawMap();
        status("");
      });
    }

    syncShown();
    renderRouteInfo();
    renderCheckpoints();
    renderStations();
    renderSaved();
    renderFromPlan();
    renderResults();
    setupMapFirst(form, { panesKey: PANES_KEY, sidesKey: SIDES_KEY, rightName: "results" });
    return form;
  },
};
