// Comms on the Move: lay a route, mark checkpoints on it, and see how a
// transmitter driving it does. Link shows the route colored by the link to the
// best of one or more fixed stations; Coverage steps the vehicle along the route with its coverage.
// The math is in lib/cotm.ts; terrain comes from the same tiles as Coverage.

import * as L from "leaflet";
import type { Calculator } from ".";
import { DATA_ATTRIBUTION, addClearControl, createMap, showDefaultView } from "./mapKit";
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
import { MAX_IMPORT_BYTES, importRoute } from "../lib/tak";
import { MODES, VOICE_QUALITIES, qualityAllowanceDb } from "../lib/modes";
import { fromMeters, toMeters, wattsToDbm } from "../lib/units";
import { escapeHtml } from "../lib/html";
import { rfIcon } from "../ui/rfIcons";
import { marginAt } from "../lib/coverage";
import { cumulative, coveragePositions, pointAlong, projectOnRoute, routeLengthM, sampleRoute } from "../lib/route";
import { type CotmRadios, type CoverageSpot, type RouteStep, coverageAt, routeLink, routeRuns, routeShares, stationSpots } from "../lib/cotm";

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
}

interface CotmState {
  mode: "link" | "coverage";
  route: LatLon[];
  checkpoints: Checkpoint[];
  /** Fixed stations for Link, named points like the checkpoints. */
  stations: Checkpoint[];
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
  const route = (Array.isArray(raw.route) ? raw.route : []).filter(okPoint).slice(0, MAX_ROUTE_POINTS).map((p) => ({ lat: p.lat, lon: p.lon }));
  const named = (list: unknown, max: number) =>
    (Array.isArray(list) ? list : [])
      .filter(okPoint)
      .slice(0, max)
      .map((c) => ({ lat: c.lat, lon: c.lon, name: typeof (c as Checkpoint).name === "string" ? (c as Checkpoint).name.slice(0, 40) : "" }));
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
      <p class="note" data-out="routeInfo"></p>`)}
    ${pane("checkpoints", "sites", "Checkpoints", `
      <ul class="cp-list" data-out="cps"></ul>
      <div class="cotm-tools"><button type="button" class="secondary" data-action="addCp">${rfIcon("pin")}<span>Add checkpoint</span></button></div>`)}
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
        <div class="cotm-tools"><button type="button" class="secondary" data-action="placeSite">${rfIcon("pin")}<span>Add station</span></button></div>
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
      <div class="card-head"><h2 class="with-icon">${PANE_ICONS.mapping}Comms on the Move</h2></div>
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
  title: "Comms on the Move",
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
    let overlay: L.ImageOverlay | undefined;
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
    const radios = (): CotmRadios | string => {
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
    // Sized by its label in CSS (a null size lets Leaflet leave it to the stylesheet).
    const cpIcon = (label: string) => L.divIcon({ className: "cp-pin", html: `<span>${escapeHtml(label)}</span>`, iconSize: null as unknown as L.PointExpression });

    // Redraws the route (colored by the link when there are results), its points, the checkpoints and the site.
    const drawMap = () => {
      if (!map) return;
      layers?.remove();
      layers = L.layerGroup().addTo(map);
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
      // Route points: drag to move.
      state.route.forEach((p, i) => {
        const m = L.marker([p.lat, p.lon], { icon: dotIcon, draggable: true, title: `Point ${i + 1}`, keyboard: false }).addTo(layers!);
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
        m.bindTooltip(`${escapeHtml(cpName(i))}${where ? `: ${QUALITY_WORDS[where.quality]}, ${dbText(where.marginDb)}${escapeHtml(via)}` : ""}`, { direction: "top", offset: [12, -4] });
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
    };

    const initMap = () => {
      if (map || !form.isConnected) return;
      map = createMap(out("map"), fitAll, { taskbar: true });
      map.attributionControl.addAttribution(DATA_ATTRIBUTION);
      addClearControl(map, "the route", () => {
        state.route = [];
        state.checkpoints = [];
        state.stations = [];
        routeChanged();
        renderStations();
      }, () => "Clear the route, checkpoints and stations");
      map.on("click", (e: L.LeafletMouseEvent) => {
        const p = { lat: e.latlng.lat, lon: e.latlng.lng };
        if (tool === "draw") {
          if (state.route.length >= MAX_ROUTE_POINTS) return hint(`Up to ${MAX_ROUTE_POINTS} route points.`);
          state.route.push(p);
          routeChanged();
        } else if (tool === "cp") {
          if (state.route.length < 2) return hint("Draw the route first.");
          if (state.checkpoints.length >= MAX_CHECKPOINTS) return hint(`Up to ${MAX_CHECKPOINTS} checkpoints.`);
          const at = projectOnRoute(state.route, p);
          state.checkpoints.push({ name: "", lat: at.at.lat, lon: at.at.lon });
          setTool("");
          checkpointsChanged();
        } else if (tool === "site") {
          if (state.stations.length >= MAX_STATIONS) return hint(`Up to ${MAX_STATIONS} stations.`);
          state.stations.push({ name: "", ...p });
          setTool("");
          stationsChanged();
        }
      });
      fitAll(map);
      drawMap();
    };
    const waitForPage = () => (form.isConnected ? initMap() : setTimeout(waitForPage, 50));
    waitForPage();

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
            .map((st, i) => `<li data-st="${i}"><span class="cp-badge">${stLetter(i)}</span><input type="text" maxlength="40" placeholder="Station ${stLetter(i)}" aria-label="Station ${stLetter(i)} name" value="${escapeHtml(st.name)}" /><button type="button" class="secondary icon-btn" data-action="delSt" aria-label="Delete station ${stLetter(i)}">${rfIcon("close")}</button></li>`)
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

    const routeChanged = () => {
      sortCheckpoints();
      resultsStale();
      save();
      renderRouteInfo();
      renderCheckpoints();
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
        const { lines, points } = await importRoute(file.name, new Uint8Array(await file.arrayBuffer()));
        if (!lines.length) return hint("No route line found in that file. KML, KMZ, GPX and TAK routes work.");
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
        hint("That file couldn't be read.");
      }
    });

    // ---- Analysis ----
    const QUALITY_WORDS: Record<string, string> = { good: "Good", marginal: "Marginal", fail: "No link" };
    const stepNear = (d: number) => linkSteps?.reduce((a, b) => (Math.abs(b.d - d) < Math.abs(a.d - d) ? b : a));
    const status = (t: string) => {
      out("status").textContent = t;
    };
    const stopPlay = () => {
      if (playing !== undefined) clearInterval(playing);
      playing = undefined;
      const b = form.querySelector('[data-action="play"]');
      if (b) b.innerHTML = `${rfIcon("chevronRight")}Play`;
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
          const stations = state.stations.map((st) => ({ lat: st.lat, lon: st.lon }));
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
          // One spot at a time, letting the page breathe between them.
          for (let i = 0; i < at.length; i++) {
            if (controller.signal.aborted) return;
            status(`Working out coverage ${i + 1} of ${at.length}…`);
            await new Promise((res) => setTimeout(res, 0));
            spots.push(coverageAt(pointAlong(state.route, at[i], cum), at[i], rad, DETAIL, (p) => grid.sample(p), r));
            if (i === 0) renderResults();
            else updateSlider();
          }
        }
        status("");
        renderResults();
        drawMap();
      } catch (err) {
        if (controller.signal.aborted) return;
        status(navigator.onLine ? `Couldn't load terrain: ${(err as Error).message}` : "No connection, and this area's terrain isn't saved yet.");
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
      vehicle?.remove();
      vehicle = undefined;
      if (!map || state.mode !== "coverage" || !spots.length) return;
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
      overlay = L.imageOverlay(canvas.toDataURL(), [
        [site.lat - dLat, site.lon - dLon],
        [site.lat + dLat, site.lon + dLon],
      ], { interactive: false, className: "coverage-overlay" }).addTo(map);
      vehicle = L.marker([site.lat, site.lon], { icon: radioMarker("TX"), interactive: false }).addTo(map);
    };
    const updateSlider = () => {
      const slider = form.querySelector<HTMLInputElement>('[data-out="slider"]');
      if (!slider) return;
      slider.max = String(Math.max(0, spots.length - 1));
      slider.value = String(spotIndex);
      const s = spots[spotIndex];
      if (s) {
        out("spotWhere").innerHTML = spotLabel(s);
        out("spotShare").textContent = `${Math.round(goodShare(s) * 100)}% of ${distText(s.samples.radiusM)} radius good`;
      }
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
          ${each}`;
        return;
      }
      if (!spots.length) {
        el.innerHTML = "";
        return;
      }
      el.innerHTML = `
        <div class="spot-head"><span data-out="spotWhere"></span><span data-out="spotShare"></span></div>
        <div class="spot-row">
          <button type="button" class="secondary" data-action="play">${rfIcon("chevronRight")}Play</button>
          <input type="range" data-out="slider" min="0" max="0" step="1" value="0" aria-label="Position along the route" />
        </div>`;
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
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action="play"]');
      if (!b || !spots.length) return;
      if (playing !== undefined) return stopPlay();
      if (spotIndex >= spots.length - 1) spotIndex = 0;
      b.innerHTML = `${rfIcon("close")}Stop`;
      playing = window.setInterval(() => {
        if (spotIndex >= spots.length - 1) return stopPlay();
        spotIndex++;
        updateSlider();
        drawSpot();
      }, 700);
    });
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
    renderResults();
    setupMapFirst(form, { panesKey: PANES_KEY, sidesKey: SIDES_KEY, rightName: "results" });
    return form;
  },
};
