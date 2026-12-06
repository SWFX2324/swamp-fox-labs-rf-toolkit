// The Net Planner page: build the nets, and the sites they use, in one place. Each
// net is a group of stations on one frequency; stations are sites, which
// other nets can share. One map shows every site and the paths each net
// needs; the health card judges each net with the Mesh Planner's link math
// over terrain (see planVerdict), checks the radios at each site (co-site),
// and whether the terrain for every path is saved for offline use.

import { formatCoordinates, parseCoordinates } from "../lib/coords";
import * as L from "leaflet";
import type { Calculator } from ".";
import { DATA_ATTRIBUTION, addClearControl, createMap, showDefaultView } from "./mapKit";
import { PANE_ICONS, moveModeBar, pane, setupMapFirst, sideToggles } from "./mapFirst";
import { radioMarker } from "./radioIcon";
import { twoTap } from "./twoTap";
import { openNetIn } from "./planSession";
import { adoptPreset, loadPresets } from "./presetManager";
import { IMPORT_ACCEPT, SHARE_ICONS, downloadFile } from "./planBar";
import { scanPlanQr, showPlanQr } from "./qrShare";
import { RADIO_FILE, radioIconFile } from "./radioIcon";
import { buildKml, buildZip, fileName } from "../lib/export";
import { MAX_IMPORT_BYTES, buildDataPackage, emptyImportText, importPoints } from "../lib/tak";
import { linkLineStyle } from "../lib/linkLines";
import { type SharedPlan, isEmptyPlan, packPlan, planFromShareHash, planShareHash, unpackPlan, withPresetIds } from "../lib/planShare";
import { kindWords, mhz, offWords } from "./cosite";
import { pathsMissingTerrain } from "./readiness";
import { deratedSensitivity, fallbackEnvironment, getSettings } from "./settingsStore";
import { globalK, readModel } from "./modelFields";
import { fetchPathElevations } from "./tileElevation";
import { landCoverAt } from "./landCoverTiles";
import { connectorsDb } from "../lib/appSettings";
import { type Environment, findEnvironment, withTreeHeight } from "../lib/environment";
import { AUTO_ENVIRONMENT } from "../lib/landCover";
import { type LatLon, distanceBetweenM, samplePath } from "../lib/geo";
import { sampleCount } from "../lib/profile";
import { createPathStore, pathKey } from "../lib/pathStore";
import { ladder } from "../lib/radioPresets";
import { fromMeters, toMeters } from "../lib/units";
import { DEFAULT_VOICE_KBPS, type NetVerdict, SHORT_PATH_M, type Terrain, judgeNet, netRadio } from "../lib/planVerdict";
import { escapeHtml } from "../lib/html";
import { rfIcon } from "../ui/rfIcons";
import { MODES, VOICE_QUALITIES } from "../lib/modes";
import { CUT_ALLOWANCE, type ElementLength, cutLength, designs } from "../lib/antenna";
import { BB2590_AH, BB2590_V, CHARGE_HOURS, GENERATOR_LIMIT, RX_MIN_W, RX_SHARE, SUPPLY_EFFICIENCY, TX_EFFICIENCY, generatorText, hoursText, siteSheet } from "../lib/siteSheet";
import { formatFeetInches } from "../lib/units";
import { cositeHits, radioLetter } from "../lib/intermod";
import { printPreview } from "./printPreview";
import {
  MAX_MEMBERS,
  MAX_NETS,
  MAX_SITES,
  NET_CHANNELS,
  NET_TYPES,
  STATION_ROLES,
  type NetChannel,
  type NetType,
  type Plan,
  type PlanNet,
  type PlanSite,
  controlOf,
  emptyPlan,
  loadPlan,
  modeWidthKHz,
  netPairs,
  newNet,
  newSite,
  planPaths,
  removeMember,
  roleOf,
  savePlan,
  setRole,
  siteRadios,
  withHeightUnit,
} from "../lib/plan";

const PANES_KEY = "rf-toolkit:plan-panes";
const SIDES_KEY = "rf-toolkit:plan-sides";

/** A color for each net by its place in the list, so its paths and swatch match. */
const NET_COLORS = ["#3987e5", "#a26be0", "#22a99e", "#e0803a", "#d6589c", "#6f9a2c", "#c9a227", "#5b6ee1", "#c2563f", "#3aa0c9", "#9c7b57", "#7d8597"];
const netColor = (i: number) => NET_COLORS[i % NET_COLORS.length];

const storage = {
  getItem: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  setItem: (k: string, v: string) => localStorage.setItem(k, v),
};

/** Voice modes a net can use (and hopping, for hopping voice radios). */
const VOICE_MODES = MODES.filter((m) => m.voice || m.id === "hopping");

const template = `
  <div class="lb-shell floating">
  ${sideToggles("plan health")}
  <div class="lb-left">
    ${pane("plan", "sites", "Plan", `
      <div class="fields">
        <label class="wide">Plan name
          <input name="planName" type="text" maxlength="40" placeholder="Name this plan" autocomplete="off" />
        </label>
      </div>
      <div class="plan-reset"><button type="button" class="secondary" data-action="clearPlan">Start a new plan</button></div>`)}
    ${pane("nets", "radio", "Nets", `
      <div class="net-list" data-out="nets"></div>
      <div class="net-add">
        <select data-out="newType" aria-label="Type of net to add">${NET_TYPES.map((t) => `<option value="${t.id}">${t.name}</option>`).join("")}</select>
        <button type="button" class="secondary" data-action="addNet">Add net</button>
      </div>`)}
    ${pane("sites", "pin", "Sites", `
      <div class="site-sheets" data-out="sheets"></div>
      <div class="sheet-actions"><button type="button" class="secondary" data-action="printSheets">${rfIcon("download")}Print site sheets</button></div>`)}
    ${pane("routes", "mapping", "Routes", `
      <ul class="cp-list saved-routes plan-routes" data-out="routes"></ul>
      <div class="sheet-actions"><button type="button" class="secondary" data-action="newRoute">${rfIcon("pin")}New route in the COTM Planner</button></div>`)}
    ${pane("share", "share", "Share", `
      <div class="plan-card">
        <h3 class="share-head">Export</h3>
        <div class="share-grid">
          <button type="button" class="share-choice" data-s="tak">${SHARE_ICONS.tak}TAK</button>
          <button type="button" class="share-choice" data-s="kmz">${SHARE_ICONS.earth}Google Earth</button>
          <button type="button" class="share-choice" data-s="file">${SHARE_ICONS.file}Plan file</button>
          <button type="button" class="share-choice" data-s="link">${SHARE_ICONS.link}Send link</button>
          <button type="button" class="share-choice" data-s="qr">${SHARE_ICONS.qr}QR code</button>
        </div>
        <h3 class="share-head">Import</h3>
        <div class="share-grid">
          <button type="button" class="share-choice" data-s="import" title="A plan file, or sites from KML, KMZ, CoT or a TAK data package">${SHARE_ICONS.file}From file</button>
          <button type="button" class="share-choice" data-s="scan">${SHARE_ICONS.scan}Scan QR</button>
        </div>
        <input type="file" data-s="picker" accept=".json,${IMPORT_ACCEPT}" hidden />
        <p class="note plan-status" data-out="shareStatus" role="status"></p>
      </div>`)}
  </div>

  <div class="lb-map">
    <div class="map plan-map" data-out="map"></div>
    <p class="map-status" data-out="hint"></p>
  </div>

  <aside class="results lb-right">
    <section class="card">
      <div class="card-head"><h2 class="with-icon">${PANE_ICONS.gauge}Plan health</h2></div>
      <div data-out="health"></div>
    </section>
  </aside>
  </div>
`;

/** Said when a typed location can't be read. */
const BAD_LOCATION = "That location wasn't understood. Use decimal degrees like 35.22710, -80.84310, or MGRS.";

export const planCalculator: Calculator = {
  id: "plan",
  title: "Net Planner",
  // Builds the page from the saved plan; every change saves and redraws.
  render() {
    const form = document.createElement("form");
    form.className = "calculator plan-page map-first";
    form.innerHTML = template;
    form.addEventListener("submit", (e) => e.preventDefault());
    const out = (name: string) => form.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;

    let plan: Plan = loadPlan(storage);
    // Heights follow the unit in Settings.
    const settingsUnit = () => (getSettings().heightUnit === "m" ? "m" : "ft");
    plan = withHeightUnit(plan, settingsUnit());
    // The net whose card is open: its paths draw bold, and "Add on map" adds to it.
    let activeNet = plan.nets[0]?.id ?? "";
    // The net a map tap adds a station to, while placing.
    let placingFor = "";
    let map: L.Map | undefined;
    let clearControl: { setVisible(v: boolean): void } | undefined;
    const markers = new Map<string, L.Marker>();
    let lines: L.LayerGroup | undefined;
    let routeLayer: L.LayerGroup | undefined;
    // Each net's verdict from the last health check, by net id.
    let verdicts = new Map<string, NetVerdict>();

    // Terrain for each path, by pathKey from the first site to the second as fetched.
    const terrain = new Map<string, Terrain>();
    const store = createPathStore(storage);
    let loading: AbortController | undefined;

    const siteById = (id: string) => plan.sites.find((s) => s.id === id);
    const siteNumber = (id: string) => plan.sites.findIndex((s) => s.id === id) + 1;
    const siteName = (id: string) => {
      const s = siteById(id);
      return s ? s.name.trim() || `Site ${siteNumber(id)}` : "?";
    };

    // Saves the plan; if storage refuses, says so on the map.
    const save = () => {
      if (!savePlan(storage, plan)) out("hint").textContent = "This browser wouldn't save the plan. Storage may be full or blocked.";
    };

    // Shows or clears the map's hint line.
    const hint = (text: string) => {
      out("hint").textContent = text;
    };

    // ---- Nets pane ----
    const presets = () => loadPresets("mesh");

    // The estimated draw for a net's radio, for the draw fields' placeholders.
    const drawHint = (net: PlanNet) => {
      const rf = Number.parseFloat(net.power);
      return rf > 0 ? { tx: String(Math.round((rf / TX_EFFICIENCY) * 10) / 10), rx: String(Math.round(Math.max(RX_MIN_W, rf * RX_SHARE) * 10) / 10) } : { tx: "", rx: "" };
    };

    // A role's select for one station: the list names each role in full; the closed box shows its letter.
    const roleSelect = (net: PlanNet, m: string) => {
      const role = roleOf(net, m);
      const options = [`<option value="" ${role ? "" : "selected"}>No role</option>`, ...STATION_ROLES.map((r) => `<option value="${r.id}" ${r.id === role ? "selected" : ""}>${r.name} (${r.id})</option>`)].join("");
      const name = role ? STATION_ROLES.find((r) => r.id === role)!.name : "No role";
      return `<span class="role-pick${role ? " has-role" : ""}" title="${name}"><select data-action="role" aria-label="Role for ${escapeHtml(siteName(m))}">${options}</select><span class="role-letter" aria-hidden="true">${role || "–"}</span></span>`;
    };

    // One net's card: its settings and its stations.
    const netCard = (net: PlanNet, i: number) => {
      const sat = net.channel === "satcom";
      const voice = net.type !== "data";
      const data = net.type !== "voice" && !sat;
      const control = controlOf(net);
      const others = plan.sites.filter((s) => !net.members.includes(s.id));
      const preset = data ? presets().find((p) => p.id === net.preset) : undefined;
      const hasLadder = ladder(preset).length > 0;
      const presetOptions = presets()
        .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === net.preset ? "selected" : ""}>${escapeHtml(p.name)}</option>`)
        .join("");
      const num = (f: string, label: string, unit: string, attrs = "") =>
        `<label>${label}<span class="input-unit"><input data-f="${f}" type="number" inputmode="decimal" step="any" ${attrs} value="${escapeHtml((net as unknown as Record<string, string>)[f])}" /><span class="unit">${unit}</span></span></label>`;
      const channel = NET_CHANNELS.find((c) => c.id === net.channel)!;
      return `
      <details class="net-item" data-net="${net.id}" ${net.id === activeNet ? "open" : ""}>
        <summary><span class="net-swatch" style="background:${netColor(i)}"></span><span class="net-title">${escapeHtml(net.name || `Net ${i + 1}`)}</span><span class="net-meta">${NET_TYPES.find((t) => t.id === net.type)!.name} · ${channel.short} · ${net.members.length}</span>${rfIcon("chevronDown", "pane-chevron")}</summary>
        <div class="net-body">
          <div class="fields">
            <label>Name<input data-f="name" type="text" maxlength="40" value="${escapeHtml(net.name)}" /></label>
            <label>Type<select data-f="type">${NET_TYPES.map((t) => `<option value="${t.id}" ${t.id === net.type ? "selected" : ""}>${t.name}</option>`).join("")}</select></label>
            <label class="wide">Mode<select data-f="channel">${NET_CHANNELS.map((c) => `<option value="${c.id}" ${c.id === net.channel ? "selected" : ""}>${c.name} (${c.short})</option>`).join("")}</select></label>
            ${sat ? `${num("freq", "Transmit", "MHz", 'min="0"')}${num("rxFreq", "Receive", "MHz", 'min="0"')}` : num("freq", "Frequency", "MHz", 'min="0"')}
            ${num("width", "Channel width", "kHz", 'min="0"')}
            ${voice && net.channel === "sc" ? `<label>Modulation<select data-f="mode">${VOICE_MODES.filter((m) => m.id !== "hopping").map((m) => `<option value="${m.id}" ${m.id === net.mode ? "selected" : ""}>${escapeHtml(m.name)}</option>`).join("")}</select></label>
            <label>Voice quality<select data-f="voiceQuality">${VOICE_QUALITIES.filter((q) => q.id !== "threshold").map((q) => `<option value="${q.id}" ${q.id === net.voiceQuality ? "selected" : ""}>${q.name}</option>`).join("")}</select></label>` : ""}
            ${data ? `<label class="wide">Radio preset<select data-f="preset"><option value="">None</option>${presetOptions}</select></label>` : ""}
            ${num("power", "Power", "W", 'min="0"')}
            ${sat ? "" : num("gain", "Antenna gain", "dBi", `placeholder="${getSettings().antennaGainDbi}"`)}
            ${hasLadder || sat ? "" : num("sens", "Sensitivity", "dBm", 'max="0" placeholder="−110"')}
            ${net.type === "voicedata" && !sat ? num("voiceRate", "Voice stream", "kbps", `min="0" placeholder="${DEFAULT_VOICE_KBPS}"`) : ""}
          </div>
          <details class="net-more"><summary>Power draw and duty cycle</summary>
            <div class="fields">
              ${num("txDraw", "Draw on transmit", "W", `min="0" placeholder="${drawHint(net).tx}"`)}
              ${num("rxDraw", "Draw on receive", "W", `min="0" placeholder="${drawHint(net).rx}"`)}
              ${num("talk", "TX duty cycle", "%", 'min="0" max="100" placeholder="10"')}
            </div>
            <p class="note">Blank uses an estimate from the power that leans high, so battery runtime errs short.</p>
          </details>
          <h4 class="net-sub">Stations <span>· C net control, AC assistant, X guard</span></h4>
          <ul class="member-list">${net.members
            .map(
              (m) => `<li data-member="${m}">
                ${roleSelect(net, m)}
                <span class="member-num">${siteNumber(m)}</span>
                <span class="member-name">${escapeHtml(siteName(m))}</span>
                ${net.type === "voice" && !sat && m !== control ? `<button type="button" class="secondary icon-btn" data-action="openLink" title="Open this path to net control in the Link Planner" aria-label="Open ${escapeHtml(siteName(m))} to net control in the Link Planner">${rfIcon("link")}</button>` : ""}
                <button type="button" class="secondary icon-btn" data-action="removeMember" aria-label="Take ${escapeHtml(siteName(m))} off this net">${rfIcon("close")}</button>
              </li>`,
            )
            .join("")}</ul>
          <div class="member-add">
            <button type="button" class="secondary" data-action="placeOnMap" ${net.members.length >= MAX_MEMBERS || plan.sites.length >= MAX_SITES ? "disabled" : ""}>${rfIcon("pin")}${placingFor === net.id ? "Tap the map…" : "Add on map"}</button>
            ${net.members.length < MAX_MEMBERS && plan.sites.length < MAX_SITES ? `<input data-action="addAt" type="text" placeholder="Or type lat, lon or MGRS" aria-label="Add a station at a location" autocomplete="off" spellcheck="false" />` : ""}
            ${others.length && net.members.length < MAX_MEMBERS ? `<select data-action="addExisting" aria-label="Add an existing site"><option value="">Add a site…</option>${others.map((s) => `<option value="${s.id}">${escapeHtml(siteName(s.id))}</option>`).join("")}</select>` : ""}
          </div>
          <div class="net-actions">
            ${net.type !== "voice" && !sat ? `<button type="button" class="secondary" data-action="openMesh" ${net.members.length < 2 ? "disabled" : ""}>Open in Mesh Planner</button>` : ""}
            <button type="button" class="secondary danger-link" data-action="deleteNet">Delete net</button>
          </div>
        </div>
      </details>`;
    };

    // Redraws the net cards.
    const renderNets = () => {
      out("nets").innerHTML = plan.nets.length
        ? plan.nets.map(netCard).join("")
        : '<p class="note">No nets yet. Pick a type and add one.</p>';
      form.querySelector<HTMLButtonElement>('[data-action="addNet"]')!.disabled = plan.nets.length >= MAX_NETS;
      for (const b of out("nets").querySelectorAll<HTMLButtonElement>('[data-action="deleteNet"]')) {
        const id = b.closest<HTMLElement>("[data-net]")!.dataset.net!;
        twoTap(b, "Tap again to delete this net", () => {
          plan.nets = plan.nets.filter((n) => n.id !== id);
          if (activeNet === id) activeNet = plan.nets[0]?.id ?? "";
          changed(true);
        });
      }
    };

    // ---- Map ----
    // Draws every site as a numbered marker and every net's paths in its color, the open net's bold.
    const drawMap = () => {
      if (!map) return;
      clearControl?.setVisible(plan.sites.length > 0 || plan.nets.length > 0 || plan.routes.length > 0);
      for (const [id, m] of markers) {
        if (!siteById(id)) {
          m.remove();
          markers.delete(id);
        }
      }
      plan.sites.forEach((s, i) => {
        let m = markers.get(s.id);
        if (!m) {
          m = L.marker([s.lat, s.lon], { draggable: true, icon: radioMarker(i + 1) }).addTo(map!);
          m.on("dragend", () => {
            const site = siteById(s.id);
            if (!site) return;
            const p = m!.getLatLng();
            site.lat = p.lat;
            site.lon = p.lng;
            changed(false);
          });
          markers.set(s.id, m);
        }
        m.setLatLng([s.lat, s.lon]);
        m.setIcon(radioMarker(i + 1));
        m.unbindTooltip().bindTooltip(escapeHtml(siteName(s.id)), { direction: "top", offset: [0, -30] });
      });
      // Routes for Comms on the Move: a white line with a dark edge, under the nets.
      routeLayer?.remove();
      routeLayer = L.layerGroup().addTo(map);
      for (const r of plan.routes) {
        const pts = r.points.map((p) => [p.lat, p.lon] as [number, number]);
        L.polyline(pts, { color: "#0b0b0b", weight: 7, opacity: 0.35, interactive: false }).addTo(routeLayer);
        L.polyline(pts, { color: "#ffffff", weight: 3.5, opacity: 0.9 })
          .addTo(routeLayer)
          .bindTooltip(`${escapeHtml(r.name)}<br>Route`, { sticky: true })
          .on("click", () => openRoute(r.id));
      }
      lines?.remove();
      lines = L.layerGroup().addTo(map);
      plan.nets.forEach((net, i) => {
        const bold = net.id === activeNet;
        const judged = new Map((verdicts.get(net.id)?.pairs ?? []).map((p) => [`${p.a}|${p.b}`, p]));
        for (const [x, y] of netPairs(net)) {
          const a = siteById(x);
          const b = siteById(y);
          if (!a || !b) continue;
          const p = judged.get(`${x}|${y}`);
          // A path that won't connect is drawn thin and dotted, whatever the net type.
          const fail = p?.state === "fail";
          const line = L.polyline(
            [
              [a.lat, a.lon],
              [b.lat, b.lon],
            ],
            {
              color: netColor(i),
              weight: fail ? 2 : bold ? 4 : 2.5,
              opacity: bold ? 0.95 : 0.55,
              dashArray: fail ? "1 7" : net.type === "voice" ? undefined : "8 6",
              lineCap: fail ? "round" : undefined,
            },
          ).addTo(lines!);
          const state = p ? { good: "Good", marginal: "Marginal", fail: "Won't connect", unchecked: "Not checked yet" }[p.state] : "Not checked";
          const margin = p ? `, ${p.link.marginDb < 0 ? "−" : ""}${Math.abs(p.link.marginDb).toFixed(1)} dB` : "";
          line.bindTooltip(`${escapeHtml(net.name || `Net ${i + 1}`)}: ${escapeHtml(siteName(x))} to ${escapeHtml(siteName(y))}<br>${state}${margin}`, { sticky: true });
        }
      });
    };

    // Fits the map to every site, or shows the default view when there are none.
    const fitAll = (m: L.Map) => {
      const pts = [...plan.sites, ...plan.routes.flatMap((r) => r.points)].map((p) => [p.lat, p.lon] as [number, number]);
      if (pts.length) m.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 13 });
      else showDefaultView(m);
    };

    // ---- Routes: kept with the plan, drawn and edited in Comms on the Move ----
    const COTM_KEY = "rf-toolkit:cotm";
    // Puts a route (or none) into Comms on the Move and goes there.
    const openRoute = (id?: string) => {
      const r = plan.routes.find((x) => x.id === id);
      let cotm: Record<string, unknown> = {};
      try {
        cotm = JSON.parse(localStorage.getItem(COTM_KEY) ?? "{}") ?? {};
      } catch {
        // Start fresh.
      }
      cotm.route = r ? r.points : [];
      cotm.checkpoints = r ? r.checkpoints : [];
      try {
        localStorage.setItem(COTM_KEY, JSON.stringify(cotm));
      } catch {
        // Comms on the Move opens with what it had.
      }
      location.hash = "#cotm";
    };
    const renderRoutes = () => {
      const list = out("routes");
      list.innerHTML = plan.routes.length
        ? plan.routes
            .map((r) => `<li data-route="${r.id}"><button type="button" class="saved-load" data-action="openRoute"><span class="saved-name">${escapeHtml(r.name)}</span><span class="cp-dist">${routeKm(r.points)}${r.checkpoints.length ? ` · ${r.checkpoints.length} CP` : ""}</span></button><button type="button" class="secondary icon-btn" data-action="delRoute" aria-label="Delete ${escapeHtml(r.name)}">${rfIcon("close")}</button></li>`)
            .join("")
        : '<li class="note">None yet.</li>';
      for (const b of list.querySelectorAll<HTMLButtonElement>('[data-action="delRoute"]')) {
        const id = b.closest<HTMLElement>("[data-route]")!.dataset.route;
        twoTap(b, "Tap again to delete", () => {
          plan.routes = plan.routes.filter((r) => r.id !== id);
          changed(false);
          renderRoutes();
        });
      }
    };
    // A route's length in the Settings distance unit.
    const routeKm = (pts: LatLon[]) => {
      let m = 0;
      for (let i = 1; i < pts.length; i++) m += distanceBetweenM(pts[i - 1], pts[i]);
      const du = getSettings().distanceUnit === "km" ? "km" : "mi";
      const v = fromMeters(m, du);
      return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${du}`;
    };

    // Creates the map once the page is on screen; a tap adds a station to the net being placed.
    const initMap = () => {
      if (map || !form.isConnected) return;
      map = createMap(out("map"), fitAll, { taskbar: true });
      map.attributionControl.addAttribution(DATA_ATTRIBUTION);
      clearControl = addClearControl(map, "the plan", () => {
        plan = emptyPlan(plan.heightUnit);
        activeNet = "";
        placingFor = "";
        changed(true);
      }, () => "Clear every net and site from the plan");
      map.on("click", (e: L.LeafletMouseEvent) => {
        const net = plan.nets.find((n) => n.id === placingFor);
        if (!net) return;
        if (plan.sites.length >= MAX_SITES || net.members.length >= MAX_MEMBERS) {
          placingFor = "";
          hint("");
          renderNets();
          return;
        }
        const site: PlanSite = newSite(e.latlng.lat, e.latlng.lng);
        plan.sites.push(site);
        net.members.push(site.id);
        placingFor = "";
        hint("");
        changed(true);
      });
      fitAll(map);
      drawMap();
    };
    const waitForPage = () => (form.isConnected ? initMap() : setTimeout(waitForPage, 50));
    waitForPage();

    // ---- Health ----
    let healthRun = 0;

    // A net's antenna height at a site in meters; blank uses the Settings default.
    const heightM = (s: PlanSite, netId: string) => {
      const h = Number.parseFloat(s.heights[netId] ?? "");
      return h >= 0 ? toMeters(h, plan.heightUnit) : getSettings().defaultHeightM;
    };

    // Terrain from a to b: as fetched, or the reverse of b to a.
    const terrainFor = (a: PlanSite, b: PlanSite): Terrain => {
      const there = terrain.get(pathKey(a, b));
      if (there !== undefined) return there;
      const back = terrain.get(pathKey(b, a));
      return Array.isArray(back) ? [...back].reverse() : (back ?? "pending");
    };

    // Fetches terrain for every path the plan needs (from the device first), rechecking as each arrives.
    const loadTerrain = async () => {
      loading?.abort();
      const controller = new AbortController();
      loading = controller;
      const todo = planPaths(plan).filter(({ a, b }) => {
        const t = terrainFor(a as PlanSite, b as PlanSite);
        return (t === "pending" || t === "error") && distanceBetweenM(a, b) >= SHORT_PATH_M;
      });
      for (const { a, b } of todo) {
        const kept = store.lookup(a, b);
        if (kept) {
          terrain.set(pathKey(a, b), kept);
          continue;
        }
        try {
          const elev = await fetchPathElevations(samplePath(a, b, sampleCount(distanceBetweenM(a, b))), controller.signal);
          if (controller.signal.aborted) return;
          terrain.set(pathKey(a, b), elev);
          store.remember(a, b, elev);
        } catch {
          if (controller.signal.aborted) return;
          terrain.set(pathKey(a, b), "error");
        }
        void renderHealth();
      }
      if (todo.length && !controller.signal.aborted) void renderHealth();
    };

    // Land cover at every site, when Environment in Settings is Auto: read once per set of positions.
    let cover: { key: string; points?: Environment[]; error?: boolean } | undefined;
    const environmentAt = (): ((s: PlanSite) => Environment | undefined) => {
      const s = getSettings();
      const trees = (e: Environment) => withTreeHeight(e, s.treeHeightM);
      if (s.environment !== AUTO_ENVIRONMENT) {
        const fixed = trees(findEnvironment(s.environment));
        return () => fixed;
      }
      const key = JSON.stringify(plan.sites.map((x) => [x.lat, x.lon]));
      if (cover?.key !== key && plan.sites.length) {
        const mine: NonNullable<typeof cover> = { key };
        cover = mine;
        const sites = plan.sites.map((x) => ({ lat: x.lat, lon: x.lon }));
        landCoverAt(sites)
          .then((p) => (mine.points = p.map((x) => x.environment)))
          .catch(() => (mine.error = true))
          .finally(() => cover === mine && void renderHealth());
      }
      const at = new Map(plan.sites.map((x, i) => [x.id, i]));
      // Where the map can't be read, the Settings fallback stands in.
      if (cover?.error) {
        const fb = trees(fallbackEnvironment());
        return () => fb;
      }
      return (site) => {
        const e = cover?.points?.[at.get(site.id) ?? -1];
        return e ? trees(e) : undefined;
      };
    };

    // Every net's verdict, with the Settings model, fade margin, gain and cable.
    const judgeAll = () => {
      const s = getSettings();
      const defaults = { gainDbi: s.antennaGainDbi, cableLossDb: s.cableLossDb + connectorsDb(s), fadeMarginDb: s.fadeMarginDb, derate: deratedSensitivity };
      const world = { sites: plan.sites, heightM, terrain: terrainFor, environment: environmentAt(), model: readModel(form), k: globalK() };
      verdicts = new Map(
        plan.nets.map((n) => [n.id, judgeNet(n, netRadio(n, presets().find((p) => p.id === n.preset), defaults), world, siteName)]),
      );
    };
    // Redraws the health card: a line per net, then co-site and offline terrain in a line each. Details open on a tap.
    const renderHealth = async () => {
      const run = ++healthRun;
      if (!plan.nets.length) {
        out("health").innerHTML = '<p class="note">Add a net to start. Its stations become sites on the map.</p>';
        return;
      }
      judgeAll();
      drawMap();
      type Pill = readonly [cls: string, word: string];
      // One row: a title and its pill, a short line under it when it needs a look, and more on a tap.
      const row = (lead: string, title: string, pill: Pill, note: string, more: string) => {
        const head = `<span class="hl-title">${lead}<b>${escapeHtml(title)}</b></span><span class="pill ${pill[0]}">${pill[1]}</span>`;
        const tail = note ? `<span class="hl-note">${note}</span>` : "";
        return more
          ? `<li><details class="hl-row"><summary>${head}${rfIcon("chevronDown", "hl-chevron")}${tail}</summary><div class="hl-more">${more}</div></details></li>`
          : `<li><div class="hl-row">${head}<span></span>${tail}</div></li>`;
      };
      const PILL: Record<NetVerdict["status"], Pill> = { good: ["s-good", "Good"], marginal: ["s-marginal", "Marginal"], fail: ["s-fail", "Won't work"], unchecked: ["", "Checking"], incomplete: ["", "Not set up"] };
      let good = 0;
      let judged = 0;
      const nets = plan.nets.map((n, i) => {
        const v = verdicts.get(n.id)!;
        if (v.status === "good") good++;
        if (n.channel !== "satcom") judged++;
        const pill: Pill = n.channel === "satcom" && v.status === "unchecked" ? ["", "Not checked"] : PILL[v.status];
        const ok = v.status === "good";
        const more = [...(ok ? [v.headline] : []), ...v.lines].map((l) => `<p>${escapeHtml(l)}</p>`).join("");
        return row(`<span class="net-swatch" style="background:${netColor(i)}"></span>`, n.name || `Net ${i + 1}`, pill, ok ? "" : escapeHtml(v.headline), more);
      });

      // Co-site: one line for the plan, each site's findings on a tap.
      let checked = 0;
      const sitesWithHits = plan.sites.flatMap((s) => {
        const radios = siteRadios(plan, s.id).filter((r) => r.radio.txMHz > 0 && r.radio.widthKHz > 0);
        if (radios.length < 2) return [];
        checked++;
        const hits = cositeHits(radios.map((r) => r.radio));
        if (!hits.length) return [];
        const letter = (i: number) => `${radioLetter(i)} (${escapeHtml(radios[i].net.name)})`;
        const list = hits
          .map((h) => `<li>${h.level === "likely" ? "Likely" : "Check"}: ${letter(h.victim)} receive ${mhz(radios[h.victim].radio.rxMHz)}: ${kindWords(h)}${h.kind === "spacing" ? ` (${letter(h.sources[0])})` : `, ${h.formula} = ${mhz(h.productMHz)} MHz, ${offWords(h)}`}</li>`)
          .join("");
        return [{ name: siteName(s.id), likely: hits.some((h) => h.level === "likely"), html: `<p><b>${escapeHtml(siteName(s.id))}</b></p><ul class="plan-hits">${list}</ul>` }];
      });
      const likely = sitesWithHits.filter((x) => x.likely);
      const cosite = !checked
        ? row("", "Interference", ["", "Nothing yet"], "", "")
        : !sitesWithHits.length
          ? row("", "Interference", ["s-good", "Clear"], "", "")
          : row(
              "",
              "Interference",
              likely.length ? ["s-fail", "Problems"] : ["s-marginal", "Check"],
              escapeHtml(`${likely.length ? "Likely problems" : "Worth a check"} at ${(likely.length ? likely : sitesWithHits).map((x) => x.name).join(", ")}.`),
              sitesWithHits.map((x) => x.html).join(""),
            );

      const paths = planPaths(plan);
      out("health").innerHTML = `
        <p class="hl-sum"><b>${good} of ${judged}</b> ${judged === 1 ? "net" : "nets"} good${judged < plan.nets.length ? ` <span>· ${plan.nets.length - judged} through the satellite, not checked</span>` : ""}</p>
        <ul class="hl-list">${nets.join("")}</ul>
        <ul class="hl-list hl-extra">${cosite}</ul>
        <ul class="hl-list hl-extra" data-out="offline">${row("", "Offline terrain", ["", paths.length ? "Checking" : "No paths"], "", "")}</ul>`;
      if (!paths.length) return;
      const short = await pathsMissingTerrain(paths);
      if (run !== healthRun) return;
      out("offline").innerHTML = short
        ? row("", "Offline terrain", ["s-marginal", "Missing"], `Missing for ${short} of ${paths.length} ${paths.length === 1 ? "path" : "paths"}. <a href="#ready">App Health</a>`, "")
        : row("", "Offline terrain", ["s-good", "Saved"], "", "");
    };

    // ---- Sites: each site's name, batteries, and each net's antenna; runtime and generator worked out ----
    const lengthText = (m: number) => (plan.heightUnit === "m" ? `${m < 1 ? `${Math.round(m * 1000)} mm` : `${m.toFixed(2)} m`}` : formatFeetInches(m));
    const partName = (e: ElementLength) => `${e.name}${e.count > 1 ? ` ×${e.count}` : ""}`;
    const watts = (w: number) => `${w < 10 ? w.toFixed(1) : Math.round(w)} W`;
    const defaultHeight = () => String(Math.round(fromMeters(getSettings().defaultHeightM, plan.heightUnit) * 10) / 10);
    const roleName = (net: PlanNet, id: string) => {
      const r = roleOf(net, id);
      return r ? STATION_ROLES.find((x) => x.id === r)!.name : "";
    };
    const channelShort = (c: NetChannel) => NET_CHANNELS.find((x) => x.id === c)!.short;
    // A site's runtime and generator in a few words, for its summary line.
    const siteShort = (id: string) => {
      const sh = siteSheet(plan, id);
      if (!sh.radios.length) return "No nets";
      const run = sh.hours !== undefined ? hoursText(sh.hours) : sh.batteries ? "No draw" : "No batteries";
      return sh.generator ? `${run} · ${generatorText(sh.generator)}` : run;
    };
    // A radio's draw, for its line.
    const drawText = (r: ReturnType<typeof siteSheet>["radios"][number]) => (r.avgW !== undefined ? `${watts(r.avgW)} average${r.estimated ? ", estimated" : ""}` : "no power set");
    // A radio's antenna cut list.
    const cutsHtml = (r: ReturnType<typeof siteSheet>["radios"][number]) =>
      r.antenna
        ? `<ul class="sheet-cuts">${r.antenna.lengths
            .map((e) => `<li><span>${escapeHtml(partName(e))}</span><b>${e.sum ? lengthText(e.lengthM) : e.tuned ? `cut ${lengthText(cutLength(e))}` : lengthText(e.lengthM)}</b>${e.tuned && !e.sum ? `<em>final ${lengthText(e.lengthM)}</em>` : ""}</li>`)
            .join("")}</ul>`
        : "";
    // A site's battery runtime and generator as two small charts.
    const totalsHtml = (id: string) => {
      const sh = siteSheet(plan, id);
      if (!sh.radios.length) return "";
      const n = sh.batteries;
      const site = siteById(id)!;
      const batteries = `${n} ${n === 1 ? "battery" : "batteries"}`;
      // Battery: runtime on a day scale (three days past 24 h), filled to the hours it lasts.
      const span = sh.hours !== undefined && sh.hours > 24 ? 72 : 24;
      const ticks = span === 72 ? [0, 24, 48, 72] : [0, 6, 12, 18, 24];
      const fill = sh.hours !== undefined ? Math.min(100, (sh.hours / span) * 100) : 0;
      const battery = `<div class="pv-tile">
          <div class="pv-head"><span class="pv-label">Battery</span><span class="pv-big">${sh.hours !== undefined ? hoursText(sh.hours) : "–"}</span></div>
          <div class="pv-bar" role="img" aria-label="${sh.hours !== undefined ? `Runs ${hoursText(sh.hours)} on ${batteries}` : "No runtime yet"}">
            ${fill ? `<span class="pv-seg pv-run" style="width:${fill.toFixed(1)}%" title="${sh.hours !== undefined ? hoursText(sh.hours) : ""}"></span>` : ""}
            ${ticks.slice(1, -1).map((t) => `<span class="pv-tick" style="left:${((t / span) * 100).toFixed(1)}%"></span>`).join("")}
          </div>
          <div class="pv-scale">${ticks.map((t) => `<span>${span === 72 ? t / 24 : t}${t === span ? (span === 72 ? " days" : " h") : ""}</span>`).join("")}</div>
          <div class="pv-sub">${sh.hours !== undefined ? `${batteries} · ${watts(sh.totalW)} average · ${escapeHtml(site.health || "80")}% health` : n ? "Set the nets' power to see runtime." : "Enter how many batteries the site has."}</div>
        </div>`;
      // Generator: its rating as the bar, the radios and recharging as the load, and the 80% planning line.
      const g = sh.generator;
      let gen = "";
      if (g) {
        const capW = g.kw * 1000 * g.count;
        const radiosW = g.loadW - g.chargeW;
        const pct = (w: number) => ((w / capW) * 100).toFixed(1);
        const limit = Math.round(GENERATOR_LIMIT * 100);
        gen = `<div class="pv-tile">
          <div class="pv-head"><span class="pv-label">Generator</span><span class="pv-big">${generatorText(g)}</span></div>
          <div class="pv-bar" role="img" aria-label="${watts(g.loadW)} load on ${generatorText(g)}: radios ${watts(radiosW)}${g.chargeW ? `, recharging ${watts(g.chargeW)}` : ""}">
            <span class="pv-seg pv-radios" style="width:${pct(radiosW)}%" title="Radios, all transmitting: ${watts(radiosW)}"></span>
            ${g.chargeW ? `<span class="pv-seg pv-charge" style="width:${pct(g.chargeW)}%" title="Recharging ${batteries} in about ${CHARGE_HOURS} h: ${watts(g.chargeW)}"></span>` : ""}
            <span class="pv-limit" style="left:${limit}%" title="${limit}% planning limit"></span>
          </div>
          <div class="pv-key"><span><i class="pv-radios"></i>Radios ${watts(radiosW)}</span>${g.chargeW ? `<span><i class="pv-charge"></i>Charging ${watts(g.chargeW)}</span>` : ""}<span class="pv-of">${limit}% line</span></div>
        </div>`;
      }
      const unknown = sh.unknown ? `<p class="note">${sh.unknown} ${sh.unknown === 1 ? "radio has" : "radios have"} no power set and ${sh.unknown === 1 ? "isn't" : "aren't"} counted.</p>` : "";
      return `<div class="power-viz">${battery}${gen}</div>${unknown}`;
    };
    // One site's card.
    const siteCard = (s: PlanSite, i: number) => {
      const sh = siteSheet(plan, s.id);
      const radios = sh.radios
        .map((r) => {
          const ni = plan.nets.indexOf(r.net);
          const role = roleOf(r.net, s.id);
          const options = designs.map((d) => `<option value="${d.id}" ${s.antennas[r.net.id] === d.id ? "selected" : ""}>${escapeHtml(d.name)}</option>`).join("");
          return `<div class="sheet-radio" data-net="${r.net.id}">
            <div class="sheet-radio-head"><span class="net-swatch" style="background:${netColor(ni)}"></span><b>${escapeHtml(r.net.name || `Net ${ni + 1}`)}</b>${role ? `<span class="role-badge" title="${roleName(r.net, s.id)}">${role}</span>` : ""}<span>${escapeHtml(r.net.freq || "?")} MHz · ${channelShort(r.net.channel)} · <span data-draw>${drawText(r)}</span></span></div>
            <div class="fields sheet-fields">
              <label>Antenna height<span class="input-unit"><input data-sh="height" type="number" inputmode="decimal" step="any" min="0" placeholder="${defaultHeight()}" value="${escapeHtml(s.heights[r.net.id] ?? "")}" /><span class="unit" data-hu>${plan.heightUnit}</span></span></label>
              <label>Antenna<select data-sa="antenna"><option value="">None picked</option>${options}</select></label>
            </div>
            <div data-cuts>${cutsHtml(r)}</div>
          </div>`;
        })
        .join("");
      return `<details class="net-item site-sheet" data-sheet="${s.id}">
        <summary><span class="member-num">${i + 1}</span><span class="net-title" data-sheet-out="name">${escapeHtml(siteName(s.id))}</span><span class="net-meta" data-sheet-out="short">${escapeHtml(siteShort(s.id))}</span>${rfIcon("chevronDown", "pane-chevron")}</summary>
        <div class="net-body">
          <div class="fields">
            <label>Name<input data-sf="name" type="text" maxlength="40" placeholder="Site ${i + 1}" value="${escapeHtml(s.name)}" /></label>
            <label>Location<input data-sf="loc" type="text" autocomplete="off" spellcheck="false" value="${escapeHtml(formatCoordinates(s))}" /></label>
            <label>Batteries<input data-sb="batteries" type="number" inputmode="numeric" step="1" min="0" placeholder="0" value="${escapeHtml(s.batteries)}" /></label>
            <label>Battery rating<span class="input-unit"><input data-sb="batteryAh" type="number" inputmode="decimal" step="any" min="0" placeholder="${BB2590_AH}" value="${escapeHtml(s.batteryAh)}" /><span class="unit">Ah</span></span></label>
            <label>Battery health<span class="input-unit"><input data-sb="health" type="number" inputmode="decimal" step="any" min="0" max="100" placeholder="80" value="${escapeHtml(s.health)}" /><span class="unit">%</span></span></label>
          </div>
          <p class="note sheet-note">Rating per battery in 12 V mode (sections in parallel); makers list 15 to 16.4 Ah.</p>
          ${radios || `<p class="note">This site isn't on any net yet.</p>`}
          <div data-sheet-out="totals">${totalsHtml(s.id)}</div>
          <div class="net-actions"><button type="button" class="secondary danger-link" data-action="deleteSite">Delete site</button></div>
        </div>
      </details>`;
    };
    // Redraws every site's card, keeping open the ones that were.
    const renderSheets = () => {
      const open = new Set([...out("sheets").querySelectorAll<HTMLDetailsElement>("details[data-sheet]")].filter((d) => d.open).map((d) => d.dataset.sheet));
      out("sheets").innerHTML = plan.sites.length ? plan.sites.map(siteCard).join("") : '<p class="note">Sites appear here as you add stations to nets.</p>';
      for (const d of out("sheets").querySelectorAll<HTMLDetailsElement>("details[data-sheet]")) if (open.has(d.dataset.sheet)) d.open = true;
      for (const b of out("sheets").querySelectorAll<HTMLButtonElement>('[data-action="deleteSite"]')) {
        const id = b.closest<HTMLElement>("[data-sheet]")!.dataset.sheet!;
        twoTap(b, "Tap again to delete this site", () => {
          plan.sites = plan.sites.filter((s) => s.id !== id);
          for (const n of plan.nets) removeMember(n, id);
          changed(true);
        });
      }
    };
    // Refreshes the worked-out parts of every card, leaving the fields being typed in alone.
    const refreshSheets = () => {
      for (const card of out("sheets").querySelectorAll<HTMLElement>("[data-sheet]")) {
        const id = card.dataset.sheet!;
        if (!siteById(id)) continue;
        const sh = siteSheet(plan, id);
        card.querySelector('[data-sheet-out="name"]')!.textContent = siteName(id);
        card.querySelector('[data-sheet-out="short"]')!.textContent = siteShort(id);
        card.querySelector('[data-sheet-out="totals"]')!.innerHTML = totalsHtml(id);
        for (const r of sh.radios) {
          const el = card.querySelector<HTMLElement>(`[data-net="${r.net.id}"]`);
          if (!el) continue;
          el.querySelector("[data-draw]")!.textContent = drawText(r);
          el.querySelector("[data-cuts]")!.innerHTML = cutsHtml(r);
        }
      }
    };
    out("sheets").addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement;
      const site = siteById(el.closest<HTMLElement>("[data-sheet]")?.dataset.sheet ?? "");
      if (!site) return;
      const net = el.closest<HTMLElement>("[data-net]")?.dataset.net;
      if (el.dataset.sf === "name") {
        site.name = el.value.slice(0, 40);
        save();
        refreshSheets();
        renderNets();
        drawMap();
        void renderHealth();
        return;
      }
      if (el.dataset.sb === "batteries") site.batteries = el.value.slice(0, 4);
      else if (el.dataset.sb === "batteryAh" || el.dataset.sb === "health") site[el.dataset.sb] = el.value.slice(0, 12);
      else if (el.dataset.sh === "height" && net) {
        if (el.value) site.heights[net] = el.value.slice(0, 12);
        else delete site.heights[net];
        save();
        refreshSheets();
        void renderHealth();
        return;
      } else if (el.dataset.sa === "antenna" && net) {
        if (el.value) site.antennas[net] = el.value;
        else delete site.antennas[net];
      } else return;
      save();
      refreshSheets();
    });
    // A site moved by typing its location; applied when the box is left or Enter is pressed.
    out("sheets").addEventListener("change", (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.sf !== "loc") return;
      const site = siteById(el.closest<HTMLElement>("[data-sheet]")?.dataset.sheet ?? "");
      if (!site) return;
      const at = parseCoordinates(el.value.trim());
      if (!at) {
        hint(BAD_LOCATION);
        el.value = formatCoordinates(site);
        return;
      }
      site.lat = at.lat;
      site.lon = at.lon;
      hint("");
      changed(true);
    });
    for (const type of ["input", "change"]) out("sheets").addEventListener(type, (e) => e.stopPropagation());

    // Print: one page per site, with its batteries, generator, and each net's antenna, shown in a print preview first.
    form.querySelector('[data-action="printSheets"]')!.addEventListener("click", () => {
      if (!plan.sites.length) return;
      const page = document.createElement("div");
      page.innerHTML = plan.sites
        .map((s) => {
          const sh = siteSheet(plan, s.id);
          const radios = sh.radios
            .map((r) => {
              const net = r.net;
              const ni = plan.nets.indexOf(net);
              const cuts = r.antenna
                ? `<table class="print-table"><tr><th>${escapeHtml(r.antenna.design.name)}</th><th>Final</th><th>Cut (${Math.round(CUT_ALLOWANCE * 100)}% long)</th></tr>${r.antenna.lengths
                    .map((e) => `<tr><td>${escapeHtml(partName(e))}</td><td>${lengthText(e.lengthM)}</td><td>${e.sum ? "" : e.tuned ? lengthText(cutLength(e)) : "Exact"}</td></tr>`)
                    .join("")}</table><p>Feed: ${escapeHtml(r.antenna.design.feed)}</p>`
                : "<p>No antenna picked.</p>";
              const role = roleOf(net, s.id);
              const freq = net.channel === "satcom" ? `TX ${escapeHtml(net.freq || "?")} / RX ${escapeHtml(net.rxFreq || "?")} MHz` : `${escapeHtml(net.freq || "?")} MHz`;
              const h = s.heights[net.id] || defaultHeight();
              return `<h2>${escapeHtml(net.name || `Net ${ni + 1}`)}: ${freq}${role ? ` · ${role} (${roleName(net, s.id)})` : ""}</h2>
                <p>${NET_TYPES.find((t) => t.id === net.type)!.name} · ${channelShort(net.channel)} · ${escapeHtml(net.power || "?")} W · antenna ${escapeHtml(h)} ${plan.heightUnit} up${r.avgW !== undefined ? ` · ${watts(r.avgW)} average draw at ${escapeHtml(net.talk || "10")}% TX${r.estimated ? " (estimated)" : ""}` : ""}</p>${cuts}`;
            })
            .join("");
          const n = sh.batteries;
          const battery = sh.hours !== undefined
            ? `${hoursText(sh.hours)} on ${n} ${n === 1 ? "battery" : "batteries"} (${watts(sh.totalW)} average, ${escapeHtml(s.health || "80")}% health, ${escapeHtml(s.batteryAh || String(BB2590_AH))} Ah at ${BB2590_V} V each)`
            : "No batteries entered";
          const gen = sh.generator ? `${generatorText(sh.generator)} (${watts(sh.generator.loadW)} with every radio transmitting${sh.generator.chargeW ? " and batteries recharging" : ""}, power supplies at ${Math.round(SUPPLY_EFFICIENCY * 100)}%)` : "Set the nets' power";
          return `<section class="plan-print-site">
            <h1>${escapeHtml(siteName(s.id))}</h1>
            <p>${escapeHtml(plan.name || "Net plan")} · ${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}</p>
            <p><b>Battery:</b> ${battery}</p>
            <p><b>Generator:</b> ${gen}</p>
            ${radios || "<p>Not on any net.</p>"}
            <p class="print-foot">RF Toolkit</p>
          </section>`;
        })
        .join("");
      printPreview("Site sheets", [...page.querySelectorAll<HTMLElement>(".plan-print-site")]);
    });

    // ---- Share ----
    const shareStatus = (text: string) => {
      out("shareStatus").textContent = text;
    };
    const planTitle = () => plan.name.trim() || "RF Toolkit plan";
    const shareUrl = () => `${location.origin}${location.pathname}${planShareHash(plan, presets())}`;
    const nothing = () => {
      if (plan.sites.length) return false;
      shareStatus("Add a net with stations first.");
      return true;
    };

    // The plan for Google Earth and TAK: every site, and every net's paths rated as on the map.
    const planKmz = () => {
      judgeAll();
      const STATE = { good: "Good", marginal: "Marginal", fail: "Won't connect", unchecked: "Not checked yet" } as const;
      const lines = plan.nets.flatMap((net, i) =>
        (verdicts.get(net.id)?.pairs ?? []).flatMap((p) => {
          const a = siteById(p.a);
          const b = siteById(p.b);
          if (!a || !b) return [];
          const status = p.state === "unchecked" ? undefined : p.state === "good" ? linkLineStyle("good", p.link.profile) : p.state;
          const name = net.name || `Net ${i + 1}`;
          return [{ name: `${name}: ${siteName(p.a)} to ${siteName(p.b)}`, from: a, to: b, status, description: `${name}, ${net.freq} MHz. ${STATE[p.state]}, ${p.link.marginDb.toFixed(1)} dB margin.` }];
        }),
      );
      const points = plan.sites.map((s) => ({
        name: siteName(s.id),
        lat: s.lat,
        lon: s.lon,
        description: plan.nets.filter((n) => n.members.includes(s.id)).map((n) => n.name).join(", ") || "Plan site",
      }));
      const routes = plan.routes.map((r) => ({ name: r.name, from: r.points[0], to: r.points[r.points.length - 1], path: r.points, description: `Route${r.checkpoints.length ? `, ${r.checkpoints.length} checkpoints` : ""}` }));
      const cps = plan.routes.flatMap((r) => r.checkpoints.map((c, i) => ({ name: c.name || `CP${i + 1}`, lat: c.lat, lon: c.lon, description: `${r.name}${c.note ? `: ${c.note}` : ""}` })));
      const kml = buildKml(planTitle(), [...points, ...cps], [...routes, ...lines], RADIO_FILE);
      return { file: { name: fileName(planTitle(), "kmz"), data: buildZip([{ name: "doc.kml", data: new TextEncoder().encode(kml) }, radioIconFile()]) }, points };
    };

    // A plan from elsewhere replaces this one, so it asks first unless this one is empty.
    const offerPlan = (shared: SharedPlan, from: string) => {
      const open = () => {
        const remap = new Map(shared.presets.map((p) => [p.id, adoptPreset(p, "mesh")]));
        plan = withHeightUnit(withPresetIds(shared.plan, remap), settingsUnit());
        field("planName").value = plan.name;
        activeNet = plan.nets[0]?.id ?? "";
        placingFor = "";
        changed(true);
        if (map) fitAll(map);
        shareStatus(`Opened ${plan.name ? `"${plan.name}"` : "the plan"} from ${from}.`);
      };
      if (isEmptyPlan(plan)) {
        open();
        return;
      }
      const box = document.createElement("dialog");
      box.className = "qr-dialog";
      const what = `${shared.plan.nets.length} ${shared.plan.nets.length === 1 ? "net" : "nets"}, ${shared.plan.sites.length} ${shared.plan.sites.length === 1 ? "site" : "sites"}`;
      box.innerHTML = `<div class="qr-head"><h2>Open this plan?</h2></div>
        <div class="qr-body">
          <p class="qr-note"><b>${escapeHtml(shared.plan.name || "Unnamed plan")}</b> (${what}) replaces the plan here. Send yours as a file first to keep it.</p>
          <div class="plan-offer"><button type="button" class="secondary" data-o="keep">Keep mine</button><button type="button" data-o="open">Open it</button></div>
        </div>`;
      box.addEventListener("close", () => box.remove());
      box.querySelector('[data-o="keep"]')!.addEventListener("click", () => box.close());
      box.querySelector('[data-o="open"]')!.addEventListener("click", () => {
        box.close();
        open();
      });
      document.body.append(box);
      box.showModal();
    };

    const shareEl = (name: string) => form.querySelector<HTMLElement>(`[data-s="${name}"]`)!;
    shareEl("tak").addEventListener("click", () => {
      if (nothing()) return;
      const { file, points } = planKmz();
      downloadFile(fileName(planTitle(), "zip"), buildDataPackage(planTitle(), [file], points.map((p) => ({ ...p, description: `${p.description}, from RF Toolkit` }))) as BlobPart, "application/zip");
      shareStatus("Exported. Import the .zip in ATAK, WinTAK or iTAK.");
    });
    shareEl("kmz").addEventListener("click", () => {
      if (nothing()) return;
      const { file } = planKmz();
      downloadFile(file.name, file.data as BlobPart, "application/vnd.google-earth.kmz");
      shareStatus("Exported. Open it in Google Earth or TAK.");
    });
    shareEl("file").addEventListener("click", () => {
      if (nothing()) return;
      downloadFile(fileName(planTitle(), "json"), packPlan(plan, presets()), "application/json");
      shareStatus("Saved. Open it on another device with Import, From file.");
    });
    // On a phone the share sheet offers Messages, email and the rest; elsewhere the link is copied.
    shareEl("link").addEventListener("click", async () => {
      if (nothing()) return;
      try {
        if (navigator.share) {
          await navigator.share({ title: planTitle(), url: shareUrl() });
          return;
        }
        await navigator.clipboard.writeText(shareUrl());
        shareStatus("Link copied. Anyone you send it to sees these locations.");
      } catch (err) {
        if ((err as Error).name !== "AbortError") shareStatus("Couldn't copy the link automatically in this browser.");
      }
    });
    shareEl("qr").addEventListener("click", () => {
      if (!nothing()) void showPlanQr(shareUrl());
    });
    shareEl("scan").addEventListener("click", () => void scanPlanQr());
    const picker = shareEl("picker") as HTMLInputElement;
    shareEl("import").addEventListener("click", () => {
      picker.value = "";
      picker.click();
    });
    picker.addEventListener("change", async () => {
      const file = picker.files?.[0];
      if (!file) return;
      if (file.size > MAX_IMPORT_BYTES) {
        shareStatus("That file is over 20 MB, too large to import.");
        return;
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (/\.json$/i.test(file.name)) {
          const shared = unpackPlan(new TextDecoder().decode(bytes));
          if (shared) offerPlan(shared, "the file");
          else shareStatus("That file isn't an RF Toolkit plan.");
          return;
        }
        // Points from a map file become sites, ready to add to nets.
        const points = await importPoints(file.name, bytes);
        if (!points.length) {
          shareStatus(await emptyImportText(file.name, bytes, "points"));
          return;
        }
        const room = MAX_SITES - plan.sites.length;
        const added = points.slice(0, Math.max(0, room));
        plan.sites.push(...added.map((p) => newSite(p.lat, p.lon, p.name.slice(0, 40))));
        changed(true);
        if (map) fitAll(map);
        const left = points.length - added.length;
        shareStatus(
          added.length
            ? `Added ${added.length} ${added.length === 1 ? "site" : "sites"}. Add ${added.length === 1 ? "it" : "them"} to nets with a net's Add a site list.${left ? ` ${left} more didn't fit (up to ${MAX_SITES}).` : ""}`
            : `No room for more sites (up to ${MAX_SITES}).`,
        );
      } catch {
        shareStatus("That file couldn't be read. It may be damaged or cut off.");
      }
    });
    // These are share controls, not plan edits.
    for (const type of ["input", "change"]) form.querySelector('[data-pane="share"]')!.addEventListener(type, (e) => e.stopPropagation());

    // After any change: save, and redraw. structure true also rebuilds the lists (which loses focus, so typing passes false).
    const changed = (structure: boolean) => {
      save();
      if (structure) {
        renderNets();
        renderSheets();
        renderRoutes();
      } else refreshSheets();
      drawMap();
      void renderHealth();
      void loadTerrain();
    };

    // ---- Events ----
    field("planName").value = plan.name;
    form.querySelector('[data-pane="plan"]')!.addEventListener("input", () => {
      plan.name = field("planName").value.slice(0, 40);
      changed(false);
    });
    twoTap(form.querySelector<HTMLButtonElement>('[data-action="clearPlan"]')!, "Tap again to clear the plan", () => {
      plan = emptyPlan(plan.heightUnit);
      field("planName").value = "";
      activeNet = "";
      placingFor = "";
      hint("");
      changed(true);
    });
    out("routes").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-action="openRoute"]');
      if (b) openRoute(b.closest<HTMLElement>("[data-route]")!.dataset.route);
    });
    form.querySelector('[data-action="newRoute"]')!.addEventListener("click", () => openRoute());
    renderRoutes();
    form.querySelector('[data-action="addNet"]')!.addEventListener("click", () => {
      if (plan.nets.length >= MAX_NETS) return;
      const net = newNet((out("newType") as HTMLSelectElement).value as NetType, plan.nets.length + 1);
      plan.nets.push(net);
      activeNet = net.id;
      changed(true);
    });

    // Net fields: typing saves without rebuilding; a type or mode change rebuilds (fields come and go).
    out("nets").addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement;
      const f = el.dataset.f as keyof PlanNet | undefined;
      const net = plan.nets.find((n) => n.id === el.closest<HTMLElement>("[data-net]")?.dataset.net);
      if (!f || !net) return;
      if (f === "type") {
        net.type = el.value as NetType;
        if (net.type === "data") net.mode = "data";
        else if (net.channel === "hop") net.mode = "hopping";
        else if (net.mode === "data" || net.mode === "hopping") net.mode = net.type === "voicedata" ? "digital" : "fm-narrow";
        changed(true);
        return;
      }
      if (f === "channel") {
        net.channel = el.value as NetChannel;
        // Hopping has no one channel to judge a modulation on; back on one channel, voice nets get FM again.
        if (net.channel === "hop" && net.type !== "data") net.mode = "hopping";
        else if (net.mode === "hopping") net.mode = net.type === "voicedata" ? "digital" : "fm-narrow";
        changed(true);
        return;
      }
      if (f === "mode") {
        net.mode = el.value as PlanNet["mode"];
        net.width = String(modeWidthKHz(net.mode));
        changed(true);
        return;
      }
      if (f === "preset") {
        net.preset = el.value;
        const p = presets().find((x) => x.id === el.value);
        const bw = Number.parseFloat(p?.bandwidth ?? "");
        if (bw > 0 && net.type === "data") net.width = String(bw * 1000);
        if (p?.freq && !net.freq) net.freq = p.freqUnit === "GHz" ? String(Number(p.freq) * 1000) : p.freq;
        // The preset's radio numbers, where it has them (power in watts).
        const watts = Number.parseFloat(p?.power ?? "");
        if (watts > 0) net.power = String(p?.powerUnit === "mW" ? watts / 1000 : p?.powerUnit === "dBm" ? Number((10 ** (watts / 10) / 1000).toPrecision(3)) : watts);
        if (p?.gain) net.gain = p.gain;
        if (p?.sens) net.sens = p.sens;
        changed(true);
        return;
      }
      (net as unknown as Record<string, string>)[f] = el.value.slice(0, 40);
      if (f === "name") {
        const title = el.closest("details")!.querySelector(".net-title")!;
        title.textContent = el.value || "Net";
      }
      changed(false);
    });
    out("nets").addEventListener("toggle", (e) => {
      const d = e.target as HTMLDetailsElement;
      if (d.open && d.dataset.net) {
        activeNet = d.dataset.net;
        for (const other of out("nets").querySelectorAll<HTMLDetailsElement>("details.net-item")) if (other !== d) other.open = false;
        drawMap();
      }
    }, true);
    out("nets").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-action]");
      const net = plan.nets.find((n) => n.id === (e.target as HTMLElement).closest<HTMLElement>("[data-net]")?.dataset.net);
      if (!b || !net) return;
      const member = b.closest<HTMLElement>("[data-member]")?.dataset.member;
      if (b.dataset.action === "removeMember" && member) {
        removeMember(net, member);
        changed(true);
      } else if (b.dataset.action === "openLink" && member) {
        void openNetIn("link", net.id, controlOf(net)!, member).then((ok) => ok || hint("This browser wouldn't save, so the net can't open in the Link Planner."));
      } else if (b.dataset.action === "openMesh") {
        void openNetIn("mesh", net.id).then((ok) => ok || hint("This browser wouldn't save, so the net can't open in the Mesh Planner."));
      } else if (b.dataset.action === "placeOnMap") {
        placingFor = placingFor === net.id ? "" : net.id;
        hint(placingFor ? `Tap the map to add a station to ${net.name || "this net"}.` : "");
        renderNets();
      }
    });
    out("nets").addEventListener("change", (e) => {
      const sel = e.target as HTMLSelectElement;
      if (sel.dataset.action === "role") {
        const net = plan.nets.find((n) => n.id === sel.closest<HTMLElement>("[data-net]")?.dataset.net);
        const member = sel.closest<HTMLElement>("[data-member]")?.dataset.member;
        if (net && member) setRole(net, member, sel.value as "C" | "AC" | "X" | "");
        changed(true);
        return;
      }
      if (sel.dataset.action === "addAt") {
        // A station typed in by location, for when tapping the map isn't practical.
        const net = plan.nets.find((n) => n.id === sel.closest<HTMLElement>("[data-net]")?.dataset.net);
        const text = sel.value.trim();
        if (!net || !text) return;
        const at = parseCoordinates(text);
        if (!at) {
          hint(BAD_LOCATION);
          return;
        }
        if (plan.sites.length >= MAX_SITES || net.members.length >= MAX_MEMBERS) return;
        const site = newSite(at.lat, at.lon);
        plan.sites.push(site);
        net.members.push(site.id);
        hint("");
        changed(true);
        if (map) fitAll(map);
        return;
      }
      if (sel.dataset.action !== "addExisting" || !sel.value) return;
      const net = plan.nets.find((n) => n.id === sel.closest<HTMLElement>("[data-net]")?.dataset.net);
      if (!net || net.members.includes(sel.value) || net.members.length >= MAX_MEMBERS) return;
      net.members.push(sel.value);
      changed(true);
    });
    // These are plan edits, not tool settings: keep them from the page's own input handling.
    for (const type of ["input", "change"]) out("nets").parentElement!.addEventListener(type, (e) => e.stopPropagation());

    renderNets();
    renderSheets();
    void renderHealth();
    void loadTerrain();
    // A plan arriving by share link or QR code.
    if (/^#plan\?plan=/.test(location.hash)) {
      const shared = planFromShareHash(location.hash);
      history.replaceState(null, "", "#plan");
      const offer = () => (form.isConnected ? (shared ? offerPlan(shared, "the link") : hint("That share link couldn't be read.")) : setTimeout(offer, 50));
      offer();
    }
    moveModeBar(form);
    setupMapFirst(form, { panesKey: PANES_KEY, sidesKey: SIDES_KEY, rightName: "plan health" });
    return form;
  },
};
