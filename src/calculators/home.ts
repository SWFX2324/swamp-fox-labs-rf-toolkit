// The home page: a card for each tool, with what it's for. A card opens its tool;
// every tool has an "All tools" button in the top bar back to here.

import { calculators } from ".";
import { rfIcon } from "../ui/rfIcons";
import { banner } from "./banner";
import linkArt from "../assets/tool-icons/linkAnalysis.webp";
import coverageArt from "../assets/tool-icons/mapping.webp";
import meshArt from "../assets/tool-icons/mesh.webp";
import satLinkArt from "../assets/tool-icons/satellite.webp";
import pointingArt from "../assets/tool-icons/dish.webp";
import antennaArt from "../assets/tool-icons/antennaLength.webp";
import coaxArt from "../assets/tool-icons/coax.webp";
import powerArt from "../assets/tool-icons/powerPlan.webp";
import converterArt from "../assets/tool-icons/unitConverter.webp";

/** Each tool's card: its picture (or a drawn icon) and a line on what it's for. */
const CARDS: Record<string, { icon?: string; svg?: string; blurb: string }> = {
  link: { icon: linkArt, blurb: "Check whether two radios can reach each other over real terrain, and find a relay spot when they can't." },
  coverage: { icon: coverageArt, blurb: "Map the area one site, or up to five, can reach and be heard from." },
  mesh: { icon: meshArt, blurb: "Place up to 10 nodes and see which links hold and whether the mesh stays connected." },
  antenna: { icon: antennaArt, blurb: "Cut lengths for common wire and vertical antennas, with a drawing and its radiation pattern." },
  coax: { icon: coaxArt, blurb: "See how much power a cable run loses, and compare cables for the same run." },
  sat: { icon: pointingArt, blurb: "Azimuth, elevation and skew to aim a dish at a geostationary satellite." },
  satlink: { icon: satLinkArt, blurb: "Uplink and downlink budget for a satellite terminal, and the margin it leaves." },
  power: { icon: powerArt, blurb: "Add up your equipment's power draw and size a generator to carry it." },
  convert: { icon: converterArt, blurb: "Convert watts and dBm, SWR and return loss, dBi and dBd, and decibel ratios." },
  ready: { svg: rfIcon("shield"), blurb: "Check that the app, maps and terrain your plans need are saved before you lose signal." },
  plan: { svg: rfIcon("sites"), blurb: "Build your nets and the sites they use in one place: one map, and checks across the whole plan." },
  cosite: { svg: rfIcon("radio"), blurb: "Radios at one site: find mixing products, harmonics and close transmitters that land on a receiver." },
  troubleshoot: { svg: rfIcon("wrench"), blurb: "Step-by-step checks when a radio link won't work, most likely cause first." },
};

const ARROW = rfIcon("chevronRight");

/** The tools in groups, in the order they're shown. */
const GROUPS: [title: string, ids: string[]][] = [
  ["Map planning", ["plan", "link", "coverage", "mesh"]],
  ["Antennas and satellite", ["antenna", "satlink", "sat"]],
  ["Station", ["coax", "power", "cosite", "convert"]],
  ["Field", ["ready", "troubleshoot"]],
];

/** The home page: the banner, then a card for each tool in its group, with its picture, name and a one-line description. */
export function renderHome(): HTMLElement {
  const page = document.createElement("div");
  page.className = "home";
  const tools = calculators.filter((c) => c.inTabBar !== false && CARDS[c.id]);
  // A tool not in any group still gets a card, in a last group of its own.
  const grouped = new Set(GROUPS.flatMap(([, ids]) => ids));
  const extra = tools.filter((c) => !grouped.has(c.id)).map((c) => c.id);
  const groups = extra.length ? [...GROUPS, ["More", extra] as [string, string[]]] : GROUPS;
  // One tool's card.
  const card = (c: (typeof tools)[number]) => `
        <a class="tool-card" href="#${c.id}">
          ${CARDS[c.id].icon ? `<img class="tool-art" src="${CARDS[c.id].icon}" width="64" height="64" alt="" decoding="async" />` : `<span class="tool-art tool-art-icon">${CARDS[c.id].svg}</span>`}
          <span class="tool-text">
            <span class="tool-title">${c.title}</span>
            <span class="tool-blurb">${CARDS[c.id].blurb}</span>
          </span>
          <span class="tool-go">${ARROW}</span>
        </a>`;
  page.innerHTML = `
    ${banner("Radio planning for the field", "Links, coverage, mesh and satellite over real terrain. Works offline once loaded.")}
    ${groups
      .map(([title, ids]) => {
        const cards = ids.map((id) => tools.find((c) => c.id === id)).filter((c) => !!c);
        return cards.length ? `<section class="home-group"><h2 class="home-group-title">${title}</h2><div class="home-grid">${cards.map(card).join("")}</div></section>` : "";
      })
      .join("")}`;
  return page;
}
