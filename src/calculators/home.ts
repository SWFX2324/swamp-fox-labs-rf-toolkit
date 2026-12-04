// The home page: a card for each tool, with what it's for. A card opens its tool;
// every tool has an "All tools" button in the top bar back to here.

import { calculators } from ".";
import { rfIcon } from "../ui/rfIcons";
import { banner } from "./banner";
import { toolArt } from "../ui/toolArt";

/** Each tool's card: a line on what it's for. Its picture comes from toolArt. */
const CARDS: Record<string, { blurb: string }> = {
  link: { blurb: "Check whether two radios can reach each other over real terrain, and find a relay spot when they can't." },
  coverage: { blurb: "Map the area one site, or up to five, can reach and be heard from." },
  mesh: { blurb: "Place up to 10 nodes and see which links hold and whether the mesh stays connected." },
  antenna: { blurb: "Cut lengths for common wire and vertical antennas, with a drawing and its radiation pattern." },
  coax: { blurb: "See how much power a cable run loses, and compare cables for the same run." },
  sat: { blurb: "Azimuth, elevation and skew to aim a dish at a geostationary satellite." },
  satlink: { blurb: "Uplink and downlink budget for a satellite terminal, and the margin it leaves." },
  power: { blurb: "Add up your equipment's power draw and size a generator to carry it." },
  convert: { blurb: "Convert watts and dBm, SWR and return loss, dBi and dBd, and decibel ratios." },
  cotm: { blurb: "Lay a route with checkpoints and see how a moving transmitter holds a link to a fixed site, or what it covers along the way." },
  ready: { blurb: "Check that the app, maps and terrain your plans need are saved before you lose signal." },
  plan: { blurb: "Build your nets and the sites they use in one place: one map, and checks across the whole plan." },
  cosite: { blurb: "Radios at one site: find mixing products, harmonics and close transmitters that land on a receiver." },
  hf: { blurb: "How an HF link holds up through the day, frequency by frequency, from NVIS nets to long paths, with the ITU's own prediction method." },
  ipnet: { blurb: "Subnets sized for your users, splitting a network, and the basics: the OSI model, cable wiring, address classes, switching and ports." },
  troubleshoot: { blurb: "Step-by-step checks when a radio link won't work, most likely cause first." },
};

const ARROW = rfIcon("chevronRight");

/** The tools in groups, in the order they're shown. */
const GROUPS: [title: string, ids: string[]][] = [
  ["Map planning", ["plan", "link", "coverage", "mesh", "cotm"]],
  ["Antennas, HF and satellite", ["antenna", "hf", "satlink", "sat"]],
  ["Station", ["coax", "power", "cosite", "convert", "ipnet"]],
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
          <span class="tool-art tool-art-icon">${toolArt(c.id) ?? rfIcon("radio")}</span>
          <span class="tool-text">
            <span class="tool-title">${c.title}</span>
            <span class="tool-blurb">${CARDS[c.id].blurb}</span>
          </span>
          <span class="tool-go">${ARROW}</span>
        </a>`;
  page.innerHTML = `
    ${banner("Communications planning for the field", "Links, coverage, mesh and satellite over real terrain. Works offline once loaded.")}
    ${groups
      .map(([title, ids]) => {
        const cards = ids.map((id) => tools.find((c) => c.id === id)).filter((c) => !!c);
        return cards.length ? `<section class="home-group"><h2 class="home-group-title">${title}</h2><div class="home-grid">${cards.map(card).join("")}</div></section>` : "";
      })
      .join("")}`;
  return page;
}
