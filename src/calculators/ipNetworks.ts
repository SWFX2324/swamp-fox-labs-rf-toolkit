// IP Networks: subnetting for junior network work, and the references that
// go with it. Subnet works out a subnet from an address and prefix, or sizes
// one for a number of users; Split carves a network into subnets of different
// sizes. The rest are references: the OSI model, Ethernet wiring, address
// classes and special ranges, switching basics and common ports.

import type { Calculator } from ".";
import { banner, networkArt } from "./banner";
import { escapeHtml } from "../lib/html";
import { rfIcon } from "../ui/rfIcons";
import {
  type Ip,
  SPECIAL_RANGES,
  type Subnet,
  addressKind,
  blockSize,
  classPrefix,
  formatIp,
  ipClass,
  parseCidr,
  parseIp,
  parsePrefix,
  prefixForHosts,
  prefixMask,
  splitNetwork,
  subnet,
  toBits,
  usableHosts,
} from "../lib/ipnet";

const KEY = "rf-toolkit:ipnet";
const MAX_ROWS = 20;

type Tab = "subnet" | "split" | "osi" | "cabling" | "addressing" | "switching" | "ports";
const TABS: [Tab, string][] = [
  ["osi", "OSI model"],
  ["cabling", "Cabling"],
  ["addressing", "Addressing"],
  ["switching", "Switching"],
  ["ports", "Ports"],
  ["subnet", "Subnetting"],
  ["split", "VLANs"],
];

interface State {
  tab: Tab;
  mode: "prefix" | "users";
  ip: string;
  prefix: string;
  netIp: string;
  users: string;
  base: string;
  rows: { name: string; users: string }[];
}

const DEFAULTS: State = {
  tab: "osi",
  mode: "prefix",
  ip: "192.168.10.77",
  prefix: "/27",
  netIp: "192.168.1.0",
  users: "50",
  base: "192.168.1.0/24",
  rows: [
    { name: "Office", users: "100" },
    { name: "Servers", users: "20" },
    { name: "Link", users: "2" },
  ],
};

function load(): State {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<State>;
    const str = (v: unknown, d: string) => (typeof v === "string" ? v.slice(0, 40) : d);
    return {
      tab: TABS.some(([t]) => t === raw.tab) ? (raw.tab as Tab) : DEFAULTS.tab,
      mode: raw.mode === "users" ? "users" : "prefix",
      ip: str(raw.ip, DEFAULTS.ip),
      prefix: str(raw.prefix, DEFAULTS.prefix),
      netIp: str(raw.netIp, DEFAULTS.netIp),
      users: str(raw.users, DEFAULTS.users),
      base: str(raw.base, DEFAULTS.base),
      rows: Array.isArray(raw.rows)
        ? raw.rows.slice(0, MAX_ROWS).map((r) => ({ name: str(r?.name, ""), users: str(r?.users, "") }))
        : DEFAULTS.rows.map((r) => ({ ...r })),
    };
  } catch {
    return { ...DEFAULTS, rows: DEFAULTS.rows.map((r) => ({ ...r })) };
  }
}

const n = (v: number) => v.toLocaleString("en-US");
const cidr = (s: Subnet) => `${formatIp(s.network)}/${s.prefix}`;

/** 32 boxes, network bits in the accent and host bits plain, grouped by octet. */
function bitsVisual(ip: Ip, prefix: number): string {
  const bits = toBits(ip);
  const octets = [0, 1, 2, 3]
    .map((o) => `<span class="ipn-oct">${[...bits.slice(o * 8, o * 8 + 8)].map((b, i) => `<i class="${o * 8 + i < prefix ? "net" : "host"}">${b}</i>`).join("")}</span>`)
    .join("");
  return `<div class="ipn-bits" role="img" aria-label="${prefix} network bits and ${32 - prefix} host bits">${octets}</div>
    <div class="ipn-bits-key"><span><i class="net"></i>Network bits: ${prefix}</span><span><i class="host"></i>Host bits: ${32 - prefix}</span></div>`;
}

/** The answer for one subnet, as a ledger. */
function subnetTable(s: Subnet): string {
  const kind = addressKind(s.network);
  const cls = ipClass(s.network);
  const def = classPrefix(cls);
  const rows: [string, string][] = [
    ["Network address", `${formatIp(s.network)}/${s.prefix}`],
    ["First usable", formatIp(s.first)],
    ["Last usable", formatIp(s.last)],
    ["Broadcast", s.prefix >= 31 ? "None" : formatIp(s.broadcast)],
    ["Subnet mask", `${formatIp(s.mask)} (/${s.prefix})`],
    ["Wildcard mask", formatIp(s.wildcard)],
    ["Usable hosts", n(s.usable)],
    ["Total addresses", n(s.total)],
    ["Class", `${cls}${def ? `, default /${def}` : cls === "D" ? ", multicast" : ", reserved"}`],
    ["Type", kind.name],
  ];
  return `<table class="ledger ipn-ledger"><tbody>${rows.map(([k, v]) => `<tr><th>${k}</th><td class="mono">${escapeHtml(v)}</td></tr>`).join("")}</tbody></table>`;
}

/** Gives each cell its column's heading, so phones can show a table row as a stacked card. */
function labelCells(root: HTMLElement) {
  for (const table of root.querySelectorAll<HTMLTableElement>("table.ipn-stack")) {
    const heads = [...table.querySelectorAll("thead th")].map((th) => th.textContent ?? "");
    for (const tr of table.querySelectorAll("tbody tr")) [...tr.children].forEach((td, i) => td.setAttribute("data-label", heads[i] ?? ""));
  }
}

// ---- References ----

const OSI = [
  { n: 7, name: "Application", pdu: "Data", what: "What the user's software talks to the network through.", eg: "HTTP, HTTPS, DNS, DHCP, SSH, FTP, SMTP, SNMP", gear: "Hosts, firewalls", g: "app" },
  { n: 6, name: "Presentation", pdu: "Data", what: "Formats, encryption and compression.", eg: "TLS, JPEG, ASCII", gear: "Hosts", g: "app" },
  { n: 5, name: "Session", pdu: "Data", what: "Opens, keeps and closes conversations.", eg: "NetBIOS, RPC", gear: "Hosts", g: "app" },
  { n: 4, name: "Transport", pdu: "Segment / datagram", what: "End to end delivery, ports, and for TCP, reliability.", eg: "TCP, UDP", gear: "Hosts, firewalls", g: "tr" },
  { n: 3, name: "Network", pdu: "Packet", what: "Logical addressing and routing between networks.", eg: "IPv4, IPv6, ICMP, OSPF", gear: "Routers, layer 3 switches", g: "net" },
  { n: 2, name: "Data link", pdu: "Frame", what: "Delivery on the local network by MAC address.", eg: "Ethernet, 802.11 Wi‑Fi, ARP, VLANs (802.1Q), STP", gear: "Switches, bridges, access points", g: "link" },
  { n: 1, name: "Physical", pdu: "Bits", what: "Signals on the wire, fiber or air.", eg: "Copper, fiber, radio; RJ45, connectors", gear: "Cables, hubs, repeaters", g: "link" },
];

function osiVisual(): string {
  return `
    <div class="osi">
      <div class="osi-head"><span>OSI</span><span>TCP/IP</span></div>
      <div class="osi-grid">
        ${OSI.map(
          (l, i) => `<div class="osi-layer osi-${l.g}" style="grid-row:${i + 1}">
            <span class="osi-n">${l.n}</span>
            <div class="osi-body"><b>${l.name}</b><span class="osi-pdu">${l.pdu}</span><p>${l.what}</p><p class="osi-eg"><span>Examples:</span> ${l.eg}</p><p class="osi-eg"><span>Gear:</span> ${l.gear}</p></div>
          </div>`,
        ).join("")}
        <div class="osi-tcp osi-app" style="grid-row:1 / span 3">Application</div>
        <div class="osi-tcp osi-tr" style="grid-row:4">Transport</div>
        <div class="osi-tcp osi-net" style="grid-row:5">Internet</div>
        <div class="osi-tcp osi-link" style="grid-row:6 / span 2">Network access</div>
      </div>
    </div>`;
}

// Wire colors are the cable's own, so they stay the same in both themes.
const WIRE: Record<string, string> = { orange: "#f08a24", green: "#2f9e46", blue: "#2c6fd6", brown: "#8a5a2c" };
const T568A = ["w-green", "green", "w-orange", "blue", "w-blue", "orange", "w-brown", "brown"];
const T568B = ["w-orange", "orange", "w-green", "blue", "w-blue", "green", "w-brown", "brown"];
const wireName = (w: string) => (w.startsWith("w-") ? `White/${w.slice(2)}` : w[0].toUpperCase() + w.slice(1));

/** An RJ45 plug from the front, clip away, pin 1 on the left, with its eight wires. */
function plug(title: string, wires: string[], id: string): string {
  const x0 = 22;
  const step = 17;
  const wire = (w: string, i: number) => {
    const x = x0 + i * step;
    const base = WIRE[w.replace("w-", "")];
    const fill = w.startsWith("w-") ? `url(#${id}-${w.slice(2)})` : base;
    return `<rect x="${x}" y="64" width="12" height="96" rx="2" fill="${fill}" stroke="#0b0b0b" stroke-opacity=".35"/>
      <rect x="${x + 1}" y="20" width="10" height="34" rx="1.5" fill="#c9a43b" stroke="#7a6320" stroke-width=".8"/>
      <text x="${x + 6}" y="182" text-anchor="middle" class="plug-pin">${i + 1}</text>`;
  };
  const stripes = ["orange", "green", "blue", "brown"]
    .map((c) => `<pattern id="${id}-${c}" width="12" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="12" height="10" fill="#f4f4f2"/><rect width="12" height="4" fill="${WIRE[c]}"/></pattern>`)
    .join("");
  return `<figure class="plug">
    <svg viewBox="0 0 180 190" role="img" aria-label="${title}: ${wires.map((w, i) => `pin ${i + 1} ${wireName(w)}`).join(", ")}">
      <defs>${stripes}</defs>
      <rect x="12" y="10" width="156" height="60" rx="6" class="plug-body"/>
      ${wires.map(wire).join("")}
    </svg>
    <figcaption>${title}</figcaption>
  </figure>`;
}

// Each cable's top speed and how far it carries it.
const CABLES: [name: string, kind: "copper" | "fiber", bandwidth: string, range: string][] = [
  ["Cat5", "copper", "100 Mb/s · 100 MHz", "100 m"],
  ["Cat5e", "copper", "1 Gb/s · 100 MHz", "100 m"],
  ["Cat6", "copper", "1 Gb/s · 10 Gb/s · 250 MHz", "100 m · 55 m at 10 Gb/s"],
  ["Cat6a", "copper", "10 Gb/s · 500 MHz", "100 m"],
  ["Cat7", "copper", "10 Gb/s · 600 MHz", "100 m"],
  ["Multimode fiber", "fiber", "10 Gb/s · 1 Gb/s", "300–400 m at 10 Gb/s · 550 m at 1 Gb/s"],
  ["Single-mode fiber", "fiber", "10–100 Gb/s", "10 km · 40 km and more"],
];

// The PoE standards: power the switch puts out per port, and what reaches the device after cable loss.
const POE: [standard: string, name: string, pse: string, pd: string, pairs: string, use: string][] = [
  ["802.3af (Type 1)", "PoE", "15.4 W", "12.95 W", "2", "Phones, basic cameras"],
  ["802.3at (Type 2)", "PoE+", "30 W", "25.5 W", "2", "Wi-Fi access points, PTZ cameras"],
  ["802.3bt (Type 3)", "PoE++", "60 W", "51 W", "4", "Multi-radio access points, small displays"],
  ["802.3bt (Type 4)", "PoE++", "90 W", "71.3 W", "4", "Displays, laptops, lighting"],
];

const PIN_USE = ["TX+", "TX−", "RX+", "", "", "RX−", "", ""];

function cablingView(): string {
  const swatch = (w: string) => {
    const c = WIRE[w.replace("w-", "")];
    const bg = w.startsWith("w-") ? `repeating-linear-gradient(120deg, #f4f4f2 0 4px, ${c} 4px 7px)` : c;
    return `<i class="wire-sw" style="background:${bg}"></i>${wireName(w)}`;
  };
  return `
    <section class="card">
      <h2 class="ipn-h">Ethernet wiring: T568A and T568B</h2>
      <div class="plugs">${plug("T568A", T568A, "pa")}${plug("T568B", T568B, "pb")}</div>
      <table class="ledger ipn-pins">
        <thead><tr><th>Pin</th><th>T568A</th><th>T568B</th><th>10/100 use</th></tr></thead>
        <tbody>${T568A.map((a, i) => `<tr><td class="mono">${i + 1}</td><td>${swatch(a)}</td><td>${swatch(T568B[i])}</td><td class="mono">${PIN_USE[i]}</td></tr>`).join("")}</tbody>
      </table>
    </section>
    <section class="card">
      <h2 class="ipn-h">Which cable</h2>
      <dl class="ipn-dl">
        <dt>Straight-through</dt><dd>The same standard on both ends, usually T568B. Unlike devices: a computer to a switch, a switch to a router.</dd>
        <dt>Crossover</dt><dd>T568A on one end, T568B on the other. Like devices: switch to switch, computer to computer. Most ports today detect and fix this on their own (auto-MDIX), so a straight cable usually works.</dd>
        <dt>Rollover (console)</dt><dd>Pins reversed end to end: 1 to 8, 2 to 7 and so on. For a computer's serial port to a switch or router's console port.</dd>
      </dl>
    </section>
    <section class="card">
      <h2 class="ipn-h">Power over Ethernet</h2>
      <div class="ipn-scroll"><table class="ledger ipn-wide ipn-stack ipn-poe">
        <thead><tr><th>Standard</th><th>Name</th><th>At the switch</th><th>At the device</th><th>Pairs</th><th>Typical use</th></tr></thead>
        <tbody>${POE.map(([std, name, pse, pd, pairs, use]) => `<tr><td class="mono">${std}</td><td><b>${name}</b></td><td class="mono">${pse}</td><td class="mono">${pd}</td><td class="mono">${pairs}</td><td>${use}</td></tr>`).join("")}</tbody>
      </table></div>
    </section>
    <section class="card">
      <h2 class="ipn-h">Cable types</h2>
      <div class="ipn-scroll"><table class="ledger ipn-wide ipn-stack ipn-cables">
        <thead><tr><th>Cable</th><th>Bandwidth</th><th>Range</th></tr></thead>
        <tbody>${CABLES.map(([name, kind, bw, range]) => `<tr><td><b>${name}</b> <span class="ipn-kind ipn-${kind}">${kind === "fiber" ? "Fiber" : "Copper"}</span></td><td class="mono">${bw}</td><td class="mono">${range}</td></tr>`).join("")}</tbody>
      </table></div>
    </section>`;
}

function addressingView(currentPrefix?: number): string {
  const classes = [
    ["A", "1 – 126", "1.0.0.0 – 126.255.255.255", "/8 (255.0.0.0)", "10.0.0.0/8", "Large networks"],
    ["B", "128 – 191", "128.0.0.0 – 191.255.255.255", "/16 (255.255.0.0)", "172.16.0.0/12", "Medium networks"],
    ["C", "192 – 223", "192.0.0.0 – 223.255.255.255", "/24 (255.255.255.0)", "192.168.0.0/16", "Small networks"],
    ["D", "224 – 239", "224.0.0.0 – 239.255.255.255", "None", "", "Multicast"],
    ["E", "240 – 255", "240.0.0.0 – 255.255.255.255", "None", "", "Reserved"],
  ];
  const special = SPECIAL_RANGES.filter((r, i, all) => all.findIndex((x) => x.name === r.name) === i || r.name !== "Private");
  const prefixes = Array.from({ length: 25 }, (_, i) => i + 8);
  return `
    <section class="card">
      <h2 class="ipn-h">Address classes</h2>
      <div class="ipn-scroll"><table class="ledger ipn-wide ipn-stack">
        <thead><tr><th>Class</th><th>First octet</th><th>Range</th><th>Default mask</th><th>Private range</th><th>Use</th></tr></thead>
        <tbody>${classes.map((r) => `<tr>${r.map((c, i) => `<td${i > 0 && i < 5 ? ' class="mono"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody>
      </table></div>
    </section>
    <section class="card">
      <h2 class="ipn-h">Special addresses</h2>
      <dl class="ipn-dl">${special.map((r) => `<dt>${escapeHtml(r.name)} <span class="mono">${r.cidr}</span></dt><dd>${escapeHtml(r.what)}</dd>`).join("")}</dl>
    </section>
    <section class="card">
      <h2 class="ipn-h">Prefix cheat sheet</h2>
      <div class="ipn-scroll"><table class="ledger ipn-wide ipn-cheat">
        <thead><tr><th>Prefix</th><th>Subnet mask</th><th>Addresses</th><th>Usable hosts</th></tr></thead>
        <tbody>${prefixes.map((p) => `<tr${p === currentPrefix ? ' class="on"' : ""}><td class="mono">/${p}</td><td class="mono">${formatIp(prefixMask(p))}</td><td class="mono">${n(blockSize(p))}</td><td class="mono">${n(usableHosts(p))}</td></tr>`).join("")}</tbody>
      </table></div>
    </section>`;
}

function switchingView(): string {
  return `
    <section class="card">
      <h2 class="ipn-h">Hubs, switches and routers</h2>
      <dl class="ipn-dl">
        <dt>Hub (layer 1)</dt><dd>Repeats every bit out every port. One collision domain, one broadcast domain.</dd>
        <dt>Switch (layer 2)</dt><dd>Learns which MAC address is on which port and forwards frames only there. Each port is its own collision domain; the whole switch (or each VLAN) is one broadcast domain.</dd>
        <dt>Router (layer 3)</dt><dd>Forwards packets between networks by IP address. Each interface is its own broadcast domain; routers don't forward broadcasts.</dd>
      </dl>
    </section>
    <section class="card">
      <h2 class="ipn-h">MAC addresses</h2>
      <dl class="ipn-dl">
        <dt>Format</dt><dd>48 bits in hex, like <span class="mono">00:1A:2B:3C:4D:5E</span>. The first half is the maker's ID (OUI); the second half is the device's.</dd>
        <dt>Broadcast</dt><dd><span class="mono">FF:FF:FF:FF:FF:FF</span> goes to every device in the broadcast domain.</dd>
        <dt>ARP</dt><dd>Finds the MAC address for an IP address on the local network. Traffic for another network goes to the default gateway's MAC instead.</dd>
        <dt>Learning</dt><dd>A switch learns from the source address of each frame. Unknown destinations and broadcasts are flooded out every port in the VLAN.</dd>
      </dl>
    </section>
    <section class="card">
      <h2 class="ipn-h">VLANs and trunks</h2>
      <dl class="ipn-dl">
        <dt>VLAN</dt><dd>Splits one switch into separate broadcast domains. Devices in different VLANs need a router or layer 3 switch to talk.</dd>
        <dt>Numbers</dt><dd>1 to 4094. VLAN 1 is the default, and 1002 to 1005 are reserved on many switches. 1 to 1005 is the normal range; 1006 to 4094 is extended.</dd>
        <dt>Access port</dt><dd>Carries one VLAN, untagged. For computers, phones and printers.</dd>
        <dt>Trunk port</dt><dd>Carries many VLANs between switches, each frame tagged with its VLAN (802.1Q). The native VLAN goes untagged and must match on both ends.</dd>
      </dl>
    </section>
    <section class="card">
      <h2 class="ipn-h">Spanning tree and links</h2>
      <dl class="ipn-dl">
        <dt>Spanning tree (STP)</dt><dd>Blocks redundant links so frames can't loop. The switch with the lowest bridge ID becomes the root.</dd>
        <dt>Port states</dt><dd>Blocking, listening, learning, forwarding (and disabled). Classic STP takes about 30 to 50 seconds to forward; rapid STP and edge ports (PortFast) are much quicker.</dd>
        <dt>Duplex mismatch</dt><dd>One end full duplex and the other half: the link works but slowly, with errors and late collisions. Set both ends the same, or both to auto.</dd>
        <dt>EtherChannel</dt><dd>Bundles several links into one logical link for more bandwidth and backup, without spanning tree blocking them.</dd>
      </dl>
    </section>`;
}

const PORTS: [string, string, string, string][] = [
  ["20, 21", "TCP", "FTP", "File transfer (data, control)"],
  ["22", "TCP", "SSH", "Secure remote shell; also SCP and SFTP"],
  ["23", "TCP", "Telnet", "Remote shell, not encrypted"],
  ["25", "TCP", "SMTP", "Sending email"],
  ["53", "TCP/UDP", "DNS", "Names to addresses"],
  ["67, 68", "UDP", "DHCP", "Address assignment (server, client)"],
  ["69", "UDP", "TFTP", "Simple file transfer, often for configs and images"],
  ["80", "TCP", "HTTP", "Web"],
  ["110", "TCP", "POP3", "Fetching email"],
  ["123", "UDP", "NTP", "Time"],
  ["143", "TCP", "IMAP", "Email kept on the server"],
  ["161, 162", "UDP", "SNMP", "Monitoring (polls, traps)"],
  ["389", "TCP", "LDAP", "Directory lookups"],
  ["443", "TCP", "HTTPS", "Secure web"],
  ["514", "UDP", "Syslog", "Log messages"],
  ["3389", "TCP", "RDP", "Remote desktop"],
];

function portsView(): string {
  return `
    <section class="card">
      <h2 class="ipn-h">Common ports</h2>
      <div class="ipn-scroll"><table class="ledger ipn-wide ipn-stack">
        <thead><tr><th>Port</th><th>Transport</th><th>Service</th><th>What it's for</th></tr></thead>
        <tbody>${PORTS.map(([p, t, s, w]) => `<tr><td class="mono">${p}</td><td>${t}</td><td><b>${s}</b></td><td>${w}</td></tr>`).join("")}</tbody>
      </table></div>
    </section>`;
}

export const ipNetworksCalculator: Calculator = {
  id: "ipnet",
  title: "IP Networks Tool",
  shortTitle: "IP",
  render() {
    const page = document.createElement("div");
    page.className = "ipn-page";
    const state = load();
    const save = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
      } catch {
        // The page still works; it just won't remember.
      }
    };
    page.innerHTML = `
      ${banner("IP Networks Tool", "", "", networkArt())}
      <nav class="ipn-tabs" aria-label="Sections">${TABS.map(([t, label]) => `<button type="button" data-tab="${t}">${label}</button>`).join("")}</nav>
      <div data-out="view"></div>`;
    const view = page.querySelector<HTMLElement>('[data-out="view"]')!;

    // ---- Subnet ----
    const subnetView = () => `
      <section class="card">
        <div class="seg ipn-mode" role="group" aria-label="Work from">
          <button type="button" data-mode="prefix">From a prefix</button>
          <button type="button" data-mode="users">From users required</button>
        </div>
        <div class="fields ipn-fields" data-show="prefix">
          <label>IP address<input name="ip" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="192.168.1.10" /></label>
          <label>Prefix or mask<input name="prefix" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="/24 or 255.255.255.0" /></label>
        </div>
        <div class="fields ipn-fields" data-show="users">
          <label>Network address<input name="netIp" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="192.168.1.0" /></label>
          <label>Users required<input name="users" type="number" inputmode="numeric" min="1" step="1" placeholder="50" /></label>
        </div>
        <p class="note ipn-err" data-out="err" role="status"></p>
        <div data-out="answer"></div>
      </section>`;
    const renderSubnet = () => {
      const err = page.querySelector<HTMLElement>('[data-out="err"]')!;
      const answer = page.querySelector<HTMLElement>('[data-out="answer"]')!;
      for (const el of page.querySelectorAll<HTMLElement>("[data-show]")) el.hidden = el.dataset.show !== state.mode;
      for (const b of page.querySelectorAll<HTMLButtonElement>("[data-mode]")) b.setAttribute("aria-pressed", String(b.dataset.mode === state.mode));
      err.textContent = "";
      answer.innerHTML = "";
      if (state.mode === "prefix") {
        // "10.1.1.1/24" in the address box works too.
        const both = parseCidr(state.ip);
        const ip = both?.ip ?? parseIp(state.ip);
        const prefix = both?.prefix ?? parsePrefix(state.prefix);
        if (ip === undefined) return void (err.textContent = state.ip.trim() ? "That address isn't four numbers from 0 to 255, like 192.168.1.10." : "Enter an IP address.");
        if (prefix === undefined) return void (err.textContent = state.prefix.trim() ? "That prefix isn't /0 to /32 or a valid mask like 255.255.255.0." : "Enter a prefix like /24 or a mask like 255.255.255.0.");
        const s = subnet(ip, prefix);
        answer.innerHTML = `${bitsVisual(ip, prefix)}${subnetTable(s)}`;
        return;
      }
      const ip = parseIp(state.netIp.replace(/\/.*$/, ""));
      const users = Math.floor(Number(state.users));
      if (ip === undefined) return void (err.textContent = state.netIp.trim() ? "That address isn't four numbers from 0 to 255, like 192.168.1.0." : "Enter the network address.");
      if (!(users >= 1)) return void (err.textContent = "Enter how many users (hosts) the subnet needs.");
      const prefix = prefixForHosts(users);
      if (prefix === undefined) return void (err.textContent = "That's more hosts than one IPv4 network holds.");
      const s = subnet(ip, prefix);
      answer.innerHTML = `<p class="ipn-fit"><b>/${prefix}</b> (${formatIp(s.mask)}) is the smallest subnet with room for ${n(users)}: ${n(s.usable)} usable, ${n(s.usable - users)} spare.</p>
        ${bitsVisual(s.network, prefix)}${subnetTable(s)}`;
    };

    // ---- Split ----
    const splitView = () => `
      <section class="card">
        <div class="fields ipn-fields">
          <label class="wide">Network<input name="base" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="192.168.1.0/24" /></label>
        </div>
        <table class="ledger ipn-rows"><thead><tr><th>VLAN</th><th>Users required</th><th></th></tr></thead><tbody data-out="rows"></tbody></table>
        <button type="button" class="secondary" data-action="addRow">Add a VLAN</button>
        <p class="note ipn-err" data-out="splitErr" role="status"></p>
        <div data-out="split"></div>
      </section>`;
    const renderRows = () => {
      page.querySelector('[data-out="rows"]')!.innerHTML = state.rows
        .map((r, i) => `<tr data-row="${i}"><td><input data-rf="name" type="text" maxlength="30" placeholder="VLAN ${i + 1}" aria-label="VLAN ${i + 1} name" value="${escapeHtml(r.name)}" /></td><td><input data-rf="users" type="number" min="1" step="1" inputmode="numeric" aria-label="Users for VLAN ${i + 1}" value="${escapeHtml(r.users)}" /></td><td><button type="button" class="secondary icon-btn" data-action="delRow" aria-label="Remove VLAN ${i + 1}">${rfIcon("close")}</button></td></tr>`)
        .join("");
      page.querySelector<HTMLButtonElement>('[data-action="addRow"]')!.disabled = state.rows.length >= MAX_ROWS;
    };
    const renderSplit = () => {
      const err = page.querySelector<HTMLElement>('[data-out="splitErr"]')!;
      const out = page.querySelector<HTMLElement>('[data-out="split"]')!;
      err.textContent = "";
      out.innerHTML = "";
      const base = parseCidr(state.base);
      if (!base || base.prefix === undefined) return void (err.textContent = "Enter the network with its prefix, like 192.168.1.0/24.");
      const reqs = state.rows.map((r, i) => ({ name: r.name.trim() || `VLAN ${i + 1}`, hosts: Math.floor(Number(r.users)) })).filter((r) => r.hosts >= 1);
      if (!reqs.length) return void (err.textContent = "Add the VLANs you need and how many users each has.");
      const whole = subnet(base.ip, base.prefix);
      const r = splitNetwork(base.ip, base.prefix, reqs);
      if (r.error) err.textContent = r.error;
      if (!r.subnets.length) return;
      const used = r.subnets.reduce((t, s) => t + s.subnet.total, 0);
      out.innerHTML = `
        <div class="ipn-scroll"><table class="ledger ipn-wide ipn-stack ipn-split">
          <thead><tr><th>VLAN</th><th>Users</th><th>Network</th><th>Usable range</th><th>Broadcast</th><th>Mask</th></tr></thead>
          <tbody>${r.subnets.map((s) => `<tr><td><b>${escapeHtml(s.name)}</b></td><td class="mono">${n(s.hosts)} of ${n(s.subnet.usable)}</td><td class="mono">${cidr(s.subnet)}</td><td class="mono">${formatIp(s.subnet.first)} – ${formatIp(s.subnet.last)}</td><td class="mono">${formatIp(s.subnet.broadcast)}</td><td class="mono">${formatIp(s.subnet.mask)}</td></tr>`).join("")}</tbody>
        </table></div>
        <div class="ipn-use" role="img" aria-label="${n(used)} of ${n(whole.total)} addresses used">${r.subnets.map((s) => `<span style="flex-grow:${s.subnet.total}" title="${escapeHtml(s.name)} ${cidr(s.subnet)}"></span>`).join("")}<span class="free" style="flex-grow:${whole.total - used}"></span></div>
`;
      labelCells(out);
    };

    // ---- Tabs ----
    const lastPrefix = () => {
      if (state.mode === "users") return prefixForHosts(Math.floor(Number(state.users)));
      return parseCidr(state.ip)?.prefix ?? parsePrefix(state.prefix);
    };
    const show = () => {
      for (const b of page.querySelectorAll<HTMLButtonElement>("[data-tab]")) b.setAttribute("aria-pressed", String(b.dataset.tab === state.tab));
      const t = state.tab;
      view.innerHTML =
        t === "subnet" ? subnetView()
        : t === "split" ? splitView()
        : t === "osi" ? `<section class="card"><h2 class="ipn-h">The OSI model</h2>${osiVisual()}</section>`
        : t === "cabling" ? cablingView()
        : t === "addressing" ? addressingView(lastPrefix())
        : t === "switching" ? switchingView()
        : portsView();
      for (const input of view.querySelectorAll<HTMLInputElement>("input[name]")) input.value = state[input.name as "ip" | "prefix" | "netIp" | "users" | "base"] ?? "";
      labelCells(view);
      if (t === "subnet") renderSubnet();
      if (t === "split") {
        renderRows();
        renderSplit();
      }
    };
    page.querySelector(".ipn-tabs")!.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-tab]");
      if (!b) return;
      state.tab = b.dataset.tab as Tab;
      save();
      show();
    });
    view.addEventListener("click", (e) => {
      const el = e.target as HTMLElement;
      const mode = el.closest<HTMLButtonElement>("[data-mode]");
      if (mode) {
        state.mode = mode.dataset.mode as State["mode"];
        save();
        return renderSubnet();
      }
      if (el.closest('[data-action="addRow"]') && state.rows.length < MAX_ROWS) {
        state.rows.push({ name: "", users: "" });
        save();
        renderRows();
        view.querySelector<HTMLInputElement>(`[data-row="${state.rows.length - 1}"] input`)?.focus();
        return renderSplit();
      }
      const del = el.closest<HTMLElement>('[data-action="delRow"]');
      if (del) {
        state.rows.splice(Number(del.closest<HTMLElement>("[data-row]")!.dataset.row), 1);
        save();
        renderRows();
        renderSplit();
      }
    });
    view.addEventListener("input", (e) => {
      const el = e.target as HTMLInputElement;
      if (el.name && el.name in state) {
        (state as unknown as Record<string, string>)[el.name] = el.value.slice(0, 40);
        save();
        return state.tab === "subnet" ? renderSubnet() : renderSplit();
      }
      const row = el.closest<HTMLElement>("[data-row]");
      if (row && el.dataset.rf) {
        state.rows[Number(row.dataset.row)][el.dataset.rf as "name" | "users"] = el.value.slice(0, 30);
        save();
        renderSplit();
      }
    });
    show();
    return page;
  },
};
