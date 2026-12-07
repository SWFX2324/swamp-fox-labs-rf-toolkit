// About: in plain English, the RF models behind the predictions, where the map
// layers and elevation come from, and how each works. Opened from the top bar,
// beside Settings.

import { escapeHtml } from "../lib/html";
import type { Calculator } from ".";
import { PANE_ICONS } from "./mapFirst";
import { banner } from "./banner";
import releaseNotes from "../releaseNotes.json";
import { updateCheckHtml, wireUpdateCheck } from "./updateCheck";

interface Item {
  name: string;
  /** Where it comes from: the standard, paper or provider. */
  source: string;
  /** What it does, in plain English. */
  how: string;
  /** Where it's used, if not obvious from the section. */
  used?: string;
}

interface Section {
  title: string;
  icon: keyof typeof PANE_ICONS;
  intro?: string;
  items: Item[];
}

const SECTIONS: Section[] = [
  {
    title: "Radio paths over terrain",
    icon: "terrain",
    intro: "Used by the VHF/UHF Link Planner, VHF/UHF Coverage Planner and MANET Mesh Planner. Each path starts from free space, then adds what the ground takes away.",
    items: [
      {
        name: "Free-space path loss",
        source: "Standard physics formula",
        how: "How much a signal spreads out and weakens over distance with nothing in the way. It's the best case: every real path loses at least this much, usually more.",
      },
      {
        name: "Longley-Rice (Irregular Terrain Model)",
        source: "U.S. NTIA, version 1.4, ported line by line from NTIA's reference code",
        how: "The main terrain model. It looks at the ground between the two antennas, including hills, ridges and the curve of the earth, and works out the extra loss from signals bending over and around them. Climate, ground type and polarization tune it to the area. Reliability and confidence say how cautious the answer is: higher numbers plan for worse days and less typical spots.",
      },
      {
        name: "Bullington diffraction",
        source: "ITU-R P.526-16",
        how: "The backup when Longley-Rice doesn't apply (above 20 GHz, or antennas outside its height range). It treats the terrain as one sharp ridge and works out how much signal bends over it. It can read a little kindly on paths with several ridges.",
      },
      {
        name: "Knife-edge floor",
        source: "ITU-R P.526-16, equation 31",
        how: "A safety check on both models. Terrain loss never reads below the loss over the single worst obstacle treated as a sharp edge. Longley-Rice smooths the ground and can miss a building or a sharp crest close to the line. When the floor sets the loss, Link Analysis shows \"knife edge\".",
      },
      {
        name: "Line of sight and the Fresnel zone",
        source: "Effective earth radius (k-factor) geometry",
        how: "Checks whether the straight line between antenna tops clears the ground. Air bends radio waves slightly back toward the earth, so the earth is treated as flatter than it is (k = 4/3 normally). A link needs about 60% of the first Fresnel zone, a football-shaped space around the line, clear to behave like open air.",
      },
      {
        name: "Two-way links",
        source: "Link budget",
        how: "Every link is worked out in both directions, since the radios at each end can differ in power and sensitivity. A link is only as good as its weaker direction.",
      },
    ],
  },
  {
    title: "Trees, buildings and ground clutter",
    icon: "env",
    intro: "Loss from what surrounds each antenna, added at each end of a path. It drops to zero once an antenna is above the clutter.",
    items: [
      {
        name: "Clutter loss",
        source: "ITU-R P.2108-1",
        how: "For most Environment choices (urban, suburban, open and so on), an antenna low among buildings or trees loses extra signal. The path is then worked out from the top of the clutter so the same obstruction isn't counted twice.",
      },
      {
        name: "Woodland loss",
        source: "ITU-R P.833-10",
        how: "Used for Dense Vegetation. A radio under the canopy takes the measured loss of being inside woodland, worked out from its real height rather than as if it stood on the treetops.",
      },
      {
        name: "Auto (satellite map)",
        source: "Sentinel-2 10 m land cover: Impact Observatory, Microsoft and Esri (CC BY 4.0)",
        how: "Instead of one Environment for everything, the app looks up the land cover under each antenna on a 10 m map made from satellite images, and picks the matching clutter profile for that end.",
      },
    ],
  },
  {
    title: "Antennas",
    icon: "pattern",
    items: [
      {
        name: "Sector and directional patterns",
        source: "3GPP TR 36.814 parabolic model",
        how: "How much weaker an antenna is off its main beam. The beam width comes from the antenna's gain, and the signal falls off smoothly away from where it's pointed, including any downtilt.",
        used: "Coverage, mesh and link sites with a sector, panel, Yagi or dish",
      },
      {
        name: "Antenna lengths",
        source: "Fraction of a wavelength × a shortening factor",
        how: "Each element is a set fraction of the wavelength, shortened a little because real wire resonates shorter than in theory. Trim on site to the lowest SWR.",
        used: "Antenna Planning Tool",
      },
      {
        name: "3D radiation patterns",
        source: "Thin-wire antenna theory",
        how: "The shape each antenna radiates in an ideal world: free space, or a perfect ground for verticals with radials. Real patterns change with height, ground and anything nearby, so use it for the shape, not exact numbers.",
        used: "Antenna Planning Tool",
      },
    ],
  },
  {
    title: "Satellite",
    icon: "satellite",
    items: [
      {
        name: "Satellite link budget",
        source: "Carrier-to-noise budget against ETSI DVB-S2 thresholds (EN 302 307-1), and DVB-S (EN 300 421) for 7/8 and BPSK",
        how: "Your small terminal works a gateway through the satellite, in two directions. The return (you to the gateway) is worked out from your uplink and the satellite's downlink to the gateway's big dish; the forward (the gateway to you) from the gateway's uplink and the satellite's downlink to your dish. Each is compared with what its modulation and FEC need. Interference from neighboring satellites isn't included, so real margins run a little lower.",
        used: "SatCom Planning Tool",
      },
      {
        name: "Pointing angles",
        source: "WGS84 earth geometry",
        how: "From your location to a geostationary satellite parked over the equator: which way to turn the dish (azimuth), how far to tilt it up (elevation) and how far to twist the feed (skew).",
        used: "SatCom Pointing Tool",
      },
      {
        name: "Magnetic compass bearing",
        source: "World Magnetic Model (WMM2025), NOAA and the British Geological Survey",
        how: "A compass points to magnetic north, not true north. The model gives the difference for your location so the bearing matches a real compass. It's built into the app, so it works offline.",
        used: "SatCom Pointing Tool",
      },
    ],
  },
  {
    title: "HF",
    icon: "pattern",
    intro: "Used by the HF Planner. MUF, FOT and critical frequency come from the same ITU method: the FOT is the MUF reached on 90% of days, and the LUF is the lowest frequency that meets the mode on half the days.",
    items: [
      {
        name: "HF circuit prediction",
        source: "ITU-R P.533-14, run with the ITU's own ITURHFProp software compiled for the browser",
        how: "Works out which frequencies the ionosphere carries between two places at each hour, how strong the signal arrives, and on how many days of the month it beats the noise by what the mode needs. It uses the ITU's monthly maps of the ionosphere (ITU-R P.1239) and a 12-month smoothed sunspot number. Every answer matches the ITU's own test cases.",
      },
      {
        name: "Radio noise",
        source: "ITU-R P.372, from the same ITU software",
        how: "Adds up atmospheric, galactic and man-made noise for the time, place and surroundings (quiet rural to city). On HF the noise floor usually decides what works more than the signal does.",
      },
      {
        name: "HF antennas over ground",
        source: "Wire antenna and its ground image, with Fresnel reflection for the ground type (ITU-R P.527); matches the ITU's NEC-computed dipole to within 0.35 dB",
        how: "Works out how much each antenna favors each elevation angle. A low dipole sends most of its signal nearly straight up, which is what NVIS needs; a vertical sends it low, which suits long paths and ground wave but not NVIS.",
      },
      {
        name: "Ground wave",
        source: "NTIA LFMF model, compiled from NTIA's code and checked against its test cases",
        how: "The signal that hugs the ground. It works at short range, best on low frequencies, with vertical antennas and over wet ground or sea. It doesn't change with the ionosphere, so it's steady day and night; only the noise changes.",
      },
    ],
  },
  {
    title: "Feed line",
    icon: "coax",
    items: [
      {
        name: "Coax loss",
        source: "Times Microwave coefficients for LMR, typical values for RG cable",
        how: "Cable loss grows with frequency and length: some from the metal conductor, some from the insulation. The app adds both for your cable, run length and connectors.",
        used: "Cable Loss Tool",
      },
      {
        name: "Loss from SWR",
        source: "ARRL Antenna Book",
        how: "When the antenna isn't a perfect match, some power bounces back down the cable and crosses it twice, losing more on the way. The app adds that to the cable loss.",
        used: "Cable Loss Tool",
      },
    ],
  },
  {
    title: "Map layers",
    icon: "mapping",
    intro: "The map you see is only a backdrop. The predictions use the elevation and land cover data, not the map pictures.",
    items: [
      {
        name: "Light and Dark",
        source: "OpenStreetMap",
        how: "Street maps drawn from OpenStreetMap's volunteer data. Dark is the same map recolored. They aren't saved for offline use, because OpenStreetMap's rules don't allow it, but tiles you've already looked at may still show.",
      },
      {
        name: "ESRI Satellite",
        source: "Esri World Imagery (Clarity), Maxar, Earthstar Geographics; labels from Esri World Boundaries and Places",
        how: "Sharp, recent satellite and aerial photos worldwide, with Esri's city and place names on top. Online only: Esri doesn't allow its imagery or labels to be saved for offline use. Maps start on it until you pick another layer.",
      },
      {
        name: "USGS Satellite",
        source: "USGS The National Map; EOxCloudless Sentinel-2 by EOX; labels from Esri",
        how: "Aerial photos over the US (about 1 m detail) and cloud-free Sentinel-2 satellite images (about 10 m) everywhere else, with Esri's place names on top while online. This is the layer the Download button saves, and the one maps fall back to with no connection.",
      },
    ],
  },
  {
    title: "Elevation data",
    icon: "terrain",
    items: [
      {
        name: "Terrain Tiles",
        source: "Mapzen, hosted by AWS Open Data; built from USGS 3DEP, SRTM, GMTED2010, ETOPO1 and national datasets",
        how: "Height of the bare ground, stored as small map tiles with the height in each pixel's color. The app reads the ground along every path or around every site from these tiles. It works at about 30 m detail, so small ridges and earthworks may not show, and trees and buildings come from the clutter settings instead. The data hasn't been updated since 2018. Download saves it for the area on screen so calculations work offline.",
      },
    ],
  },
];


export const aboutCalculator: Calculator = {
  id: "about",
  title: "About",
  // Opened from the top bar beside Settings, apart from the tools.
  inTabBar: false,
  // Builds the About page from SECTIONS: a card for each topic, with its text.
  render() {
    const page = document.createElement("div");
    page.className = "about-wrap";
    const version = releaseNotes.releases[0]?.version;
    page.innerHTML = `${banner("How it works", "The models and data behind every prediction, in plain English.", version ? `<span class="banner-meta">Version ${escapeHtml(version)}</span>` : "")}<section class="card about-update">${updateCheckHtml()}</section><div class="about-page">${SECTIONS.map(
      (s) => `
      <section class="card about-section">
        <div class="card-head"><h2 class="with-icon">${PANE_ICONS[s.icon]}${escapeHtml(s.title)}</h2></div>
        ${s.intro ? `<p class="about-intro">${escapeHtml(s.intro)}</p>` : ""}
        <dl class="about-list">
          ${s.items
            .map(
              (i) => `
            <div class="about-item">
              <dt>${escapeHtml(i.name)}</dt>
              <dd class="about-source">${escapeHtml(i.source)}${i.used ? ` · ${escapeHtml(i.used)}` : ""}</dd>
              <dd class="about-how">${escapeHtml(i.how)}</dd>
            </div>`,
            )
            .join("")}
        </dl>
      </section>`,
    ).join("")}</div>`;
    wireUpdateCheck(page, version ?? "");
    return page;
  },
};
