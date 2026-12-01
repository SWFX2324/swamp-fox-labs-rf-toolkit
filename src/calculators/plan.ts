// The Plan page: build the nets, and the sites they use, in one place. Each
// net is a group of stations on one frequency; stations are sites, which
// other nets can share. One map shows every site and the paths each net
// needs; the health card judges each net with the Mesh Planner's link math
// over terrain (see planVerdict), checks the radios at each site (co-site),
// and whether the terrain for every path is saved for offline use.

import * as L from "leaflet";
import type { Calculator } from ".";
import { DATA_ATTRIBUTION, addClearControl, createMap, showDefaultView } from "./mapKit";
import { PANE_ICONS, moveModeBar, pane, setupMapFirst, sideToggles } from "./mapFirst";
import { radioMarker } from "./radioIcon";
import { twoTap } from "./twoTap";
import { openNetIn } from "./planSession";
import { adoptPreset, loadPresets } from "./presetManager";
import { IMPORT_ACCEPT, NO_POINTS, SHARE_ICONS, downloadFile } from "./planBar";
import { scanPlanQr, showPlanQr } from "./qrShare";
import { RADIO_FILE, radioIconFile } from "./radioIcon";
import { buildKml, buildZip, fileName } from "../lib/export";
import { MAX_IMPORT_BYTES, buildDataPackage, importPoints } from "../lib/tak";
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
import { distanceBetweenM, samplePath } from "../lib/geo";
import { sampleCount } from "../lib/profile";
import { createPathStore, pathKey } from "../lib/pathStore";
import { ladder } from "../lib/radioPresets";
import { toMeters } from "../lib/units";
import { DEFAULT_VOICE_KBPS, type NetVerdict, SHORT_PATH_M, type Terrain, judgeNet, netRadio } from "../lib/planVerdict";
import { escapeHtml } from "../lib/html";
import { rfIcon } from "../ui/rfIcons";
import { MODES, VOICE_QUALITIES } from "../lib/modes";
import { CUT_ALLOWANCE, type ElementLength, cutLength, designs } from "../lib/antenna";
import { RX_MIN_W, RX_SHARE, TX_EFFICIENCY, hoursText, siteSheet } from "../lib/siteSheet";
import { formatFeetInches } from "../lib/units";
import { cositeHits, radioLetter } from "../lib/intermod";
import {
  MAX_MEMBERS,
  MAX_NETS,
  MAX_SITES,
  NET_TYPES,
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
  savePlan,
  siteRadios,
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
        <label>Antenna heights in
          <select name="heightUnit"><option value="ft">Feet</option><option value="m">Meters</option></select>
        </label>
        <label>Talk time<span class="input-unit"><input name="talk" type="number" inputmode="decimal" step="any" min="0" max="100" /><span class="unit">%</span></span></label>
        <label>Usable battery<span class="input-unit"><input name="usable" type="number" inputmode="decimal" step="any" min="0" max="100" /><span class="unit">%</span></span></label>
      </div>
      <div class="plan-reset"><button type="button" class="secondary" data-action="clearPlan">Start a new plan</button></div>`)}
    ${pane("nets", "radio", "Nets", `
      <div class="net-list" data-out="nets"></div>
      <div class="net-add">
        <select data-out="newType" aria-label="Type of net to add">${NET_TYPES.map((t) => `<option value="${t.id}">${t.name}</option>`).join("")}</select>
        <button type="button" class="secondary" data-action="addNet">Add net</button>
      </div>`)}
    ${pane("sites", "pin", "Sites", `<div class="site-list" data-out="sites"></div>`)}
    ${pane("sheets", "bolt", "Site sheets", `
      <div class="site-sheets" data-out="sheets"></div>
      <div class="sheet-actions"><button type="button" class="secondary" data-action="printSheets">${rfIcon("download")}Print site sheets</button></div>`)}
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

export const planCalculator: Calculator = {
  id: "plan",
  title: "Plan",
  // Builds the page from the saved plan; every change saves and redraws.
  render() {
    const form = document.createElement("form");
    form.className = "calculator plan-page map-first";
    form.innerHTML = template;
    form.addEventListener("submit", (e) => e.preventDefault());
    const out = (name: string) => form.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;

    let plan: Plan = loadPlan(storage);
    if (!plan.sites.length && !plan.nets.length) plan = emptyPlan(getSettings().heightUnit === "m" ? "m" : "ft");
    // The net whose card is open: its paths draw bold, and "Add on map" adds to it.
    let activeNet = plan.nets[0]?.id ?? "";
    // The net a map tap adds a station to, while placing.
    let placingFor = "";
    let map: L.Map | undefined;
    let clearControl: { setVisible(v: boolean): void } | undefined;
    const markers = new Map<string, L.Marker>();
    let lines: L.LayerGroup | undefined;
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

    // One net's card: its settings and its stations.
    const netCard = (net: PlanNet, i: number) => {
      const voice = net.type !== "data";
      const data = net.type !== "voice";
      const control = controlOf(net);
      const others = plan.sites.filter((s) => !net.members.includes(s.id));
      const preset = data ? presets().find((p) => p.id === net.preset) : undefined;
      const hasLadder = ladder(preset).length > 0;
      const presetOptions = presets()
        .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === net.preset ? "selected" : ""}>${escapeHtml(p.name)}</option>`)
        .join("");
      return `
      <details class="net-item" data-net="${net.id}" ${net.id === activeNet ? "open" : ""}>
        <summary><span class="net-swatch" style="background:${netColor(i)}"></span><span class="net-title">${escapeHtml(net.name || `Net ${i + 1}`)}</span><span class="net-meta">${NET_TYPES.find((t) => t.id === net.type)!.name} · ${net.members.length}</span>${rfIcon("chevronDown", "pane-chevron")}</summary>
        <div class="net-body">
          <div class="fields">
            <label>Name<input data-f="name" type="text" maxlength="40" value="${escapeHtml(net.name)}" /></label>
            <label>Type<select data-f="type">${NET_TYPES.map((t) => `<option value="${t.id}" ${t.id === net.type ? "selected" : ""}>${t.name}</option>`).join("")}</select></label>
            <label>Frequency<span class="input-unit"><input data-f="freq" type="number" inputmode="decimal" step="any" min="0" value="${escapeHtml(net.freq)}" /><span class="unit">MHz</span></span></label>
            <label>Channel width<span class="input-unit"><input data-f="width" type="number" inputmode="decimal" step="any" min="0" value="${escapeHtml(net.width)}" /><span class="unit">kHz</span></span></label>
            ${voice ? `<label>Mode<select data-f="mode">${VOICE_MODES.map((m) => `<option value="${m.id}" ${m.id === net.mode ? "selected" : ""}>${escapeHtml(m.name)}</option>`).join("")}</select></label>
            <label>Voice quality<select data-f="voiceQuality">${VOICE_QUALITIES.filter((q) => q.id !== "threshold").map((q) => `<option value="${q.id}" ${q.id === net.voiceQuality ? "selected" : ""}>${q.name}</option>`).join("")}</select></label>` : ""}
            ${data ? `<label class="wide">Radio preset<select data-f="preset"><option value="">None</option>${presetOptions}</select></label>` : ""}
            <label>Power<span class="input-unit"><input data-f="power" type="number" inputmode="decimal" step="any" min="0" value="${escapeHtml(net.power)}" /><span class="unit">W</span></span></label>
            <label>Antenna gain<span class="input-unit"><input data-f="gain" type="number" inputmode="decimal" step="any" placeholder="${getSettings().antennaGainDbi}" value="${escapeHtml(net.gain)}" /><span class="unit">dBi</span></span></label>
            ${hasLadder ? "" : `<label>Sensitivity<span class="input-unit"><input data-f="sens" type="number" inputmode="decimal" step="any" max="0" placeholder="−110" value="${escapeHtml(net.sens)}" /><span class="unit">dBm</span></span></label>`}
            <label>Draw on transmit<span class="input-unit"><input data-f="txDraw" type="number" inputmode="decimal" step="any" min="0" placeholder="${drawHint(net).tx}" value="${escapeHtml(net.txDraw)}" /><span class="unit">W</span></span></label>
            <label>Draw on receive<span class="input-unit"><input data-f="rxDraw" type="number" inputmode="decimal" step="any" min="0" placeholder="${drawHint(net).rx}" value="${escapeHtml(net.rxDraw)}" /><span class="unit">W</span></span></label>
            ${net.type === "voicedata" ? `<label>Voice stream<span class="input-unit"><input data-f="voiceRate" type="number" inputmode="decimal" step="any" min="0" placeholder="${DEFAULT_VOICE_KBPS}" value="${escapeHtml(net.voiceRate)}" /><span class="unit">kbps</span></span></label>` : ""}
          </div>
          <h4 class="net-sub">Stations${net.type === "voice" ? " <span>· net control marked</span>" : ""}</h4>
          <ul class="member-list">${net.members
            .map(
              (m) => `<li data-member="${m}">
                ${net.type === "voice" ? `<button type="button" class="nc-btn" data-action="control" aria-pressed="${m === control}" title="Make net control">NC</button>` : `<span class="member-num">${siteNumber(m)}</span>`}
                <span class="member-name">${escapeHtml(siteName(m))}</span>
                ${net.type === "voice" && m !== control ? `<button type="button" class="secondary icon-btn" data-action="openLink" title="Open this path to net control in Link Analysis" aria-label="Open ${escapeHtml(siteName(m))} to net control in Link Analysis">${rfIcon("link")}</button>` : ""}
                <button type="button" class="secondary icon-btn" data-action="removeMember" aria-label="Take ${escapeHtml(siteName(m))} off this net">${rfIcon("close")}</button>
              </li>`,
            )
            .join("")}</ul>
          <div class="member-add">
            <button type="button" class="secondary" data-action="placeOnMap" ${net.members.length >= MAX_MEMBERS || plan.sites.length >= MAX_SITES ? "disabled" : ""}>${rfIcon("pin")}${placingFor === net.id ? "Tap the map…" : "Add on map"}</button>
            ${others.length && net.members.length < MAX_MEMBERS ? `<select data-action="addExisting" aria-label="Add an existing site"><option value="">Add a site…</option>${others.map((s) => `<option value="${s.id}">${escapeHtml(siteName(s.id))}</option>`).join("")}</select>` : ""}
          </div>
          <div class="net-actions">
            ${net.type !== "voice" ? `<button type="button" class="secondary" data-action="openMesh" ${net.members.length < 2 ? "disabled" : ""}>Open in Mesh Planner</button>` : ""}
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

    // ---- Sites pane ----
    const renderSites = () => {
      out("sites").innerHTML = plan.sites.length
        ? plan.sites
            .map((s, i) => {
              const nets = plan.nets.filter((n) => n.members.includes(s.id)).length;
              return `<div class="site-row" data-site="${s.id}">
                <span class="member-num">${i + 1}</span>
                <input data-sf="name" type="text" maxlength="40" placeholder="Site ${i + 1}" aria-label="Site ${i + 1} name" value="${escapeHtml(s.name)}" />
                <span class="input-unit site-height"><input data-sf="height" type="number" inputmode="decimal" step="any" min="0" placeholder="Antenna height" aria-label="Site ${i + 1} antenna height" value="${escapeHtml(s.height)}" /><span class="unit">${plan.heightUnit}</span></span>
                <span class="site-nets">${nets} ${nets === 1 ? "net" : "nets"}</span>
                <button type="button" class="secondary icon-btn" data-action="deleteSite" aria-label="Delete site ${i + 1}">${rfIcon("close")}</button>
              </div>`;
            })
            .join("")
        : '<p class="note">Sites appear here as you add stations to nets.</p>';
      for (const b of out("sites").querySelectorAll<HTMLButtonElement>('[data-action="deleteSite"]')) {
        const id = b.closest<HTMLElement>("[data-site]")!.dataset.site!;
        twoTap(b, "Tap again to delete this site", () => {
          plan.sites = plan.sites.filter((s) => s.id !== id);
          for (const n of plan.nets) {
            n.members = n.members.filter((m) => m !== id);
            if (n.control === id) n.control = "";
          }
          changed(true);
        });
      }
    };

    // ---- Map ----
    // Draws every site as a numbered marker and every net's paths in its color, the open net's bold.
    const drawMap = () => {
      if (!map) return;
      clearControl?.setVisible(plan.sites.length > 0 || plan.nets.length > 0);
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
      if (plan.sites.length) m.fitBounds(L.latLngBounds(plan.sites.map((s) => [s.lat, s.lon] as [number, number])), { padding: [40, 40], maxZoom: 13 });
      else showDefaultView(m);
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

    // Antenna height at a site in meters; blank uses the Settings default.
    const heightM = (s: PlanSite) => {
      const h = Number.parseFloat(s.height);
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
    // Redraws the health card: each net's gaps, each site's co-site results, and offline terrain.
    const renderHealth = async () => {
      const run = ++healthRun;
      const row = (status: "ok" | "warn" | "bad" | "none", label: string, text: string) =>
        `<li class="ready-row ${status}"><span class="ready-mark ${status}">${status === "ok" ? rfIcon("check") : status === "bad" ? rfIcon("close") : status === "warn" ? "!" : "–"}</span><span class="ready-text"><b>${escapeHtml(label)}</b> ${text}</span></li>`;
      if (!plan.nets.length) {
        out("health").innerHTML = '<p class="note">Add a net to start. Its stations become sites on the map.</p>';
        return;
      }
      judgeAll();
      drawMap();
      const PILL = { good: ["s-good", "Good"], marginal: ["s-marginal", "Marginal"], fail: ["s-fail", "Won't work"], unchecked: ["", "Checking"], incomplete: ["", "Not set up"] } as const;
      const MARK = { good: "ok", marginal: "warn", fail: "bad", unchecked: "none", incomplete: "warn" } as const;
      const nets = plan.nets.map((n, i) => {
        const v = verdicts.get(n.id)!;
        const [cls, word] = PILL[v.status];
        const detail = v.lines.length ? `<ul class="plan-lines">${v.lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>` : "";
        return row(MARK[v.status], n.name || `Net ${i + 1}`, `<span class="pill ${cls}">${word}</span> ${escapeHtml(v.headline)}${detail}`);
      });
      const cosite = plan.sites
        .map((s) => {
          const radios = siteRadios(plan, s.id).filter((r) => r.radio.txMHz > 0 && r.radio.widthKHz > 0);
          if (radios.length < 2) return "";
          const hits = cositeHits(radios.map((r) => r.radio));
          const name = siteName(s.id);
          if (!hits.length) return row("ok", name, `${radios.length} radios, no co-site problems.`);
          const likely = hits.filter((h) => h.level === "likely").length;
          const letter = (i: number) => `${radioLetter(i)} (${escapeHtml(radios[i].net.name)})`;
          const list = hits
            .map((h) => `<li>${h.level === "likely" ? "Likely" : "Check"}: ${letter(h.victim)} receive ${mhz(radios[h.victim].radio.rxMHz)}: ${kindWords(h)}${h.kind === "spacing" ? ` (${letter(h.sources[0])})` : `, ${h.formula} = ${mhz(h.productMHz)} MHz, ${offWords(h)}`}</li>`)
            .join("");
          return row("warn", name, `${likely ? `${likely} likely` : ""}${likely && hits.length - likely ? ", " : ""}${hits.length - likely ? `${hits.length - likely} to check` : ""}.<ul class="plan-hits">${list}</ul>`);
        })
        .filter(Boolean);
      const paths = planPaths(plan);
      out("health").innerHTML = `
        <h3 class="health-head">Nets</h3><ul class="ready-list">${nets.join("")}</ul>
        <h3 class="health-head">Co-site</h3><ul class="ready-list">${cosite.length ? cosite.join("") : row("none", "", "No site has two radios yet.")}</ul>
        <h3 class="health-head">Offline</h3><ul class="ready-list" data-out="offline">${row("none", "Terrain", paths.length ? "Checking…" : "No paths yet.")}</ul>
        <p class="note health-next">Uses the fade margin, cable loss, model and environment from Settings.</p>`;
      if (!paths.length) return;
      const short = await pathsMissingTerrain(paths);
      if (run !== healthRun) return;
      out("offline").innerHTML = short
        ? row("warn", "Terrain", `Missing for ${short} of ${paths.length} ${paths.length === 1 ? "path" : "paths"}. <a href="#ready">Ready check</a>`)
        : row("ok", "Terrain", paths.length === 1 ? "Saved for the plan's path." : `Saved for all ${paths.length} paths.`);
    };

    // ---- Site sheets ----
    const lengthText = (m: number) => (plan.heightUnit === "m" ? `${m < 1 ? `${Math.round(m * 1000)} mm` : `${m.toFixed(2)} m`}` : formatFeetInches(m));
    const partName = (e: ElementLength) => `${e.name}${e.count > 1 ? ` ×${e.count}` : ""}`;
    const watts = (w: number) => `${w < 10 ? w.toFixed(1) : Math.round(w)} W`;
    // A site's runtime in a few words, for its summary line.
    const runtimeShort = (id: string) => {
      const sh = siteSheet(plan, id);
      if (!sh.radios.length) return "No nets";
      return sh.hours !== undefined ? hoursText(sh.hours) : sh.usableWh === undefined ? "No battery" : "No draw";
    };
    // The parts of a site's card worked out from the plan: radios, antennas and totals.
    const sheetCalc = (id: string) => {
      const sh = siteSheet(plan, id);
      const site = siteById(id)!;
      if (!sh.radios.length) return `<p class="note">This site isn't on any net yet.</p>`;
      const radios = sh.radios
        .map((r) => {
          const i = plan.nets.indexOf(r.net);
          const options = designs.map((d) => `<option value="${d.id}" ${site.antennas[r.net.id] === d.id ? "selected" : ""}>${escapeHtml(d.name)}</option>`).join("");
          const cuts = r.antenna
            ? `<ul class="sheet-cuts">${r.antenna.lengths
                .map((e) => `<li><span>${escapeHtml(partName(e))}</span><b>${e.sum ? lengthText(e.lengthM) : e.tuned ? `cut ${lengthText(cutLength(e))}` : lengthText(e.lengthM)}</b>${e.tuned && !e.sum ? `<em>final ${lengthText(e.lengthM)}</em>` : ""}</li>`)
                .join("")}</ul>`
            : "";
          return `<div class="sheet-radio" data-net="${r.net.id}">
            <div class="sheet-radio-head"><span class="net-swatch" style="background:${netColor(i)}"></span><b>${escapeHtml(r.net.name || `Net ${i + 1}`)}</b><span>${escapeHtml(r.net.freq || "?")} MHz · ${r.avgW !== undefined ? `${watts(r.avgW)} average${r.estimated ? ", estimated" : ""}` : "no power set"}</span></div>
            <label class="sheet-antenna">Antenna<select data-sa="antenna"><option value="">None picked</option>${options}</select></label>
            ${cuts}
          </div>`;
        })
        .join("");
      const talk = Number.parseFloat(plan.talk) || 0;
      const total = sh.hours !== undefined
        ? `<b>${hoursText(sh.hours)}</b> on this battery: ${watts(sh.totalW)} average, talking ${talk}% of the time, ${plan.usable || 80}% of the battery usable.`
        : sh.usableWh === undefined
          ? `${watts(sh.totalW)} average. Enter the battery to see how long it lasts.`
          : "Set the nets' power to see how long the battery lasts.";
      return `${radios}<p class="sheet-total">${total}${sh.unknown ? ` ${sh.unknown} ${sh.unknown === 1 ? "radio has" : "radios have"} no power set and ${sh.unknown === 1 ? "isn't" : "aren't"} counted.` : ""}</p>`;
    };
    // Redraws every site's card.
    const renderSheets = () => {
      out("sheets").innerHTML = plan.sites.length
        ? plan.sites
            .map((s, i) => `<details class="net-item site-sheet" data-sheet="${s.id}">
              <summary><span class="member-num">${i + 1}</span><span class="net-title">${escapeHtml(siteName(s.id))}</span><span class="net-meta" data-sheet-out="short">${escapeHtml(runtimeShort(s.id))}</span>${rfIcon("chevronDown", "pane-chevron")}</summary>
              <div class="net-body">
                <div class="fields">
                  <label>Battery<span class="input-unit"><input data-sb="batteryAh" type="number" inputmode="decimal" step="any" min="0" value="${escapeHtml(s.batteryAh)}" /><span class="unit">Ah</span></span></label>
                  <label>Battery voltage<span class="input-unit"><input data-sb="batteryV" type="number" inputmode="decimal" step="any" min="0" placeholder="12" value="${escapeHtml(s.batteryV)}" /><span class="unit">V</span></span></label>
                </div>
                <div data-sheet-out="calc">${sheetCalc(s.id)}</div>
              </div>
            </details>`)
            .join("")
        : '<p class="note">Sites appear here as you add stations to nets.</p>';
    };
    // Refreshes the worked-out parts of every card, leaving the fields being typed in alone.
    const refreshSheets = () => {
      for (const card of out("sheets").querySelectorAll<HTMLElement>("[data-sheet]")) {
        const id = card.dataset.sheet!;
        if (!siteById(id)) continue;
        card.querySelector('[data-sheet-out="short"]')!.textContent = runtimeShort(id);
        card.querySelector('[data-sheet-out="calc"]')!.innerHTML = sheetCalc(id);
      }
    };
    out("sheets").addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement;
      const site = siteById(el.closest<HTMLElement>("[data-sheet]")?.dataset.sheet ?? "");
      if (!site) return;
      if (el.dataset.sb === "batteryAh" || el.dataset.sb === "batteryV") site[el.dataset.sb] = el.value.slice(0, 12);
      else if (el.dataset.sa === "antenna") {
        const net = el.closest<HTMLElement>("[data-net]")!.dataset.net!;
        if (el.value) site.antennas[net] = el.value;
        else delete site.antennas[net];
      } else return;
      save();
      refreshSheets();
    });
    for (const type of ["input", "change"]) out("sheets").addEventListener(type, (e) => e.stopPropagation());

    // Print: one page per site, with its radios, battery and antenna cuts, shown only to the printer.
    form.querySelector('[data-action="printSheets"]')!.addEventListener("click", () => {
      if (!plan.sites.length) return;
      document.querySelector(".print-sheet")?.remove();
      const page = document.createElement("div");
      page.className = "print-sheet plan-print";
      page.innerHTML = plan.sites
        .map((s) => {
          const sh = siteSheet(plan, s.id);
          const radios = sh.radios
            .map((r, i) => {
              const cuts = r.antenna
                ? `<table class="print-table"><tr><th>${escapeHtml(r.antenna.design.name)}</th><th>Final</th><th>Cut (${Math.round(CUT_ALLOWANCE * 100)}% long)</th></tr>${r.antenna.lengths
                    .map((e) => `<tr><td>${escapeHtml(partName(e))}</td><td>${lengthText(e.lengthM)}</td><td>${e.sum ? "" : e.tuned ? lengthText(cutLength(e)) : "Exact"}</td></tr>`)
                    .join("")}</table><p>Feed: ${escapeHtml(r.antenna.design.feed)}</p>`
                : "<p>No antenna picked.</p>";
              const net = r.net;
              const control = net.type === "voice" && controlOf(net) === s.id ? " · net control" : "";
              return `<h2>${escapeHtml(net.name || `Net ${i + 1}`)}: ${escapeHtml(net.freq || "?")} MHz${control}</h2>
                <p>${NET_TYPES.find((t) => t.id === net.type)!.name} · ${escapeHtml(net.power || "?")} W${r.avgW !== undefined ? ` · ${watts(r.avgW)} average draw${r.estimated ? " (estimated)" : ""}` : ""}</p>${cuts}`;
            })
            .join("");
          const battery = sh.hours !== undefined ? `${hoursText(sh.hours)} on ${escapeHtml(s.batteryAh)} Ah at ${escapeHtml(s.batteryV)} V (${watts(sh.totalW)} average, ${escapeHtml(plan.talk)}% talk, ${escapeHtml(plan.usable)}% usable)` : "No battery entered";
          return `<section class="plan-print-site">
            <h1>${escapeHtml(siteName(s.id))}</h1>
            <p>${escapeHtml(plan.name || "Plan")} · ${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}${s.height ? ` · antenna ${escapeHtml(s.height)} ${plan.heightUnit} up` : ""}</p>
            <p><b>Battery:</b> ${battery}</p>
            ${radios || "<p>Not on any net.</p>"}
            <p class="print-foot">RF Toolkit</p>
          </section>`;
        })
        .join("");
      document.body.append(page);
      window.addEventListener("afterprint", () => page.remove(), { once: true });
      window.print();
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
      const kml = buildKml(planTitle(), points, lines, RADIO_FILE);
      return { file: { name: fileName(planTitle(), "kmz"), data: buildZip([{ name: "doc.kml", data: new TextEncoder().encode(kml) }, radioIconFile()]) }, points };
    };

    // A plan from elsewhere replaces this one, so it asks first unless this one is empty.
    const offerPlan = (shared: SharedPlan, from: string) => {
      const open = () => {
        const remap = new Map(shared.presets.map((p) => [p.id, adoptPreset(p, "mesh")]));
        plan = withPresetIds(shared.plan, remap);
        field("planName").value = plan.name;
        field("heightUnit").value = plan.heightUnit;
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
          shareStatus(NO_POINTS);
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
        shareStatus("That file couldn't be read.");
      }
    });
    // These are share controls, not plan edits.
    for (const type of ["input", "change"]) form.querySelector('[data-pane="share"]')!.addEventListener(type, (e) => e.stopPropagation());

    // After any change: save, and redraw. structure true also rebuilds the lists (which loses focus, so typing passes false).
    const changed = (structure: boolean) => {
      save();
      if (structure) {
        renderNets();
        renderSites();
        renderSheets();
      } else refreshSheets();
      drawMap();
      void renderHealth();
      void loadTerrain();
    };

    // ---- Events ----
    field("planName").value = plan.name;
    field("heightUnit").value = plan.heightUnit;
    field("talk").value = plan.talk;
    field("usable").value = plan.usable;
    form.querySelector('[data-pane="plan"]')!.addEventListener("input", () => {
      plan.name = field("planName").value.slice(0, 40);
      plan.heightUnit = field("heightUnit").value === "m" ? "m" : "ft";
      plan.talk = field("talk").value.slice(0, 12);
      plan.usable = field("usable").value.slice(0, 12);
      changed(false);
      for (const u of out("sites").querySelectorAll(".site-height .unit")) u.textContent = plan.heightUnit;
    });
    twoTap(form.querySelector<HTMLButtonElement>('[data-action="clearPlan"]')!, "Tap again to clear the plan", () => {
      plan = emptyPlan(plan.heightUnit);
      field("planName").value = "";
      activeNet = "";
      placingFor = "";
      hint("");
      changed(true);
    });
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
        else if (net.mode === "data") net.mode = net.type === "voicedata" ? "digital" : "fm-narrow";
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
      if (b.dataset.action === "control" && member) {
        net.control = member;
        changed(true);
      } else if (b.dataset.action === "removeMember" && member) {
        net.members = net.members.filter((m) => m !== member);
        if (net.control === member) net.control = "";
        changed(true);
      } else if (b.dataset.action === "openLink" && member) {
        if (!openNetIn("link", net.id, controlOf(net)!, member)) hint("This browser wouldn't save, so the net can't open in Link Analysis.");
      } else if (b.dataset.action === "openMesh") {
        if (!openNetIn("mesh", net.id)) hint("This browser wouldn't save, so the net can't open in the Mesh Planner.");
      } else if (b.dataset.action === "placeOnMap") {
        placingFor = placingFor === net.id ? "" : net.id;
        hint(placingFor ? `Tap the map to add a station to ${net.name || "this net"}.` : "");
        renderNets();
      }
    });
    out("nets").addEventListener("change", (e) => {
      const sel = e.target as HTMLSelectElement;
      if (sel.dataset.action !== "addExisting" || !sel.value) return;
      const net = plan.nets.find((n) => n.id === sel.closest<HTMLElement>("[data-net]")?.dataset.net);
      if (!net || net.members.includes(sel.value) || net.members.length >= MAX_MEMBERS) return;
      net.members.push(sel.value);
      changed(true);
    });
    // These are plan edits, not tool settings: keep them from the page's own input handling.
    for (const type of ["input", "change"]) out("nets").parentElement!.addEventListener(type, (e) => e.stopPropagation());

    // Site fields: typing saves and updates names elsewhere without rebuilding this list.
    out("sites").addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement;
      const site = siteById(el.closest<HTMLElement>("[data-site]")?.dataset.site ?? "");
      if (!site || !el.dataset.sf) return;
      if (el.dataset.sf === "name") site.name = el.value.slice(0, 40);
      else site.height = el.value.slice(0, 12);
      save();
      renderNets();
      drawMap();
      void renderHealth();
    });

    renderNets();
    renderSites();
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
