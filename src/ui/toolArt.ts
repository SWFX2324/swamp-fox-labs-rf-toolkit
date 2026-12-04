// The home page's tool pictures: one drawn set, two-tone on a 48 grid.
// Gear is drawn in neutral ink, signals and links in the accent, with a light
// accent fill on the main shape. Classes (see .ta in style.css):
//   a  accent line   f  accent tint fill   g  ground fill   d  accent dot   t  dashed

const ART: Record<string, string> = {
  plan: `<path class="f" d="M6 12 18 8l12 4 12-4v28l-12 4-12-4-12 4z"/><path class="o" d="M18 8v28m12-24v28"/>
    <path class="a" d="M12 31 24 19l12 8z"/><circle class="d" cx="12" cy="31" r="3.2"/><circle class="d" cx="24" cy="19" r="3.2"/><circle class="d" cx="36" cy="27" r="3.2"/>`,
  cotm: `<path class="g" d="M3 42c5-6 10-8 15-4 6-7 15-9 27 4z"/><path class="a t" d="M6 36c6-1 8-9 14-10s9 5 15 2 5-12 8-14"/>
    <circle class="d" cx="6" cy="36" r="2.6"/><circle class="d" cx="43" cy="14" r="2.6"/>
    <rect class="f" x="15" y="20" width="12" height="8" rx="2"/><path d="M19 20v-9"/><path class="a" d="M14.5 9.5a6 6 0 0 1 9 0"/>
    <circle cx="18" cy="29.5" r="1.8"/><circle cx="24.5" cy="29.5" r="1.8"/>`,
  link: `<path class="g" d="M3 42c6-9 11-11 16-5 6-8 14-12 26 5z"/><path d="M11 37V17m27 15V14"/>
    <path class="a t" d="M11 17q13.5-11 27-3"/><circle class="d" cx="11" cy="17" r="3"/><circle class="d" cx="38" cy="14" r="3"/>
    <path class="a" d="M6.5 13a6 6 0 0 1 1.5-4.5M42.5 10a6 6 0 0 0-1.5-4.5"/>`,
  coverage: `<ellipse class="f" cx="24" cy="36" rx="20" ry="8"/><ellipse class="f" cx="24" cy="36" rx="11" ry="4.4"/>
    <path d="M24 36V16m-4 20 4-8 4 8"/><circle class="d" cx="24" cy="15" r="3"/>
    <path class="a" d="M18.5 11a7.5 7.5 0 0 1 11 0M14.5 7a13 13 0 0 1 19 0"/>`,
  mesh: `<path class="a" d="M24 9 9 20l15 6 15-6zM9 20l5 19m25-19-5 19M24 26l-10 13h20L24 26M24 9v17"/>
    <circle class="f" cx="24" cy="9" r="4"/><circle class="f" cx="9" cy="20" r="4"/><circle class="f" cx="39" cy="20" r="4"/>
    <circle class="f" cx="14" cy="39" r="4"/><circle class="f" cx="34" cy="39" r="4"/><circle class="f" cx="24" cy="26" r="4"/>`,
  antenna: `<path class="a" d="M6 9v4m0-2h14m-3-2 3 2-3 2M42 9v4m0-2H28m3-2-3 2 3 2"/>
    <path d="M7 22h14m6 0h14M24 25v17"/><rect class="f" x="20.5" y="18.5" width="7" height="7" rx="1.5"/>
    <circle cx="5" cy="22" r="1.8"/><circle cx="43" cy="22" r="1.8"/><path class="o" d="M17 42h14"/>`,
  satlink: `<g transform="rotate(-25 22 13)"><rect class="f" x="18" y="8" width="9" height="10" rx="1.5"/>
    <rect class="f" x="5" y="10" width="10" height="6" rx="1"/><rect class="f" x="30" y="10" width="10" height="6" rx="1"/><path d="M15 13h3m9 0h3"/></g>
    <path class="a t" d="M24 21l8 13m-3-14 7 12"/><path d="M28 41a8 8 0 0 0 13-9zm7-1v3m-4 0h8"/>`,
  sat: `<path d="M19 33v9m-7 1h14"/><path class="f" d="M7 14Q7 35 28 35z"/><path d="m13 29 12-12"/>
    <path class="o" d="M26 16h16"/><path class="a t" d="M26 16 38 4"/><path class="a" d="M37 16a11 11 0 0 0-3.2-7.8"/><circle class="d" cx="25.5" cy="16.5" r="2.8"/>`,
  coax: `<circle class="f" cx="20" cy="25" r="14"/><circle cx="20" cy="25" r="14"/><circle cx="20" cy="25" r="9.5"/><circle class="o" cx="20" cy="25" r="5"/>
    <path d="M34 25c4 0 5 3 5 6"/><rect class="f" x="35.5" y="31" width="7" height="6" rx="1"/><path class="a" d="M39 37v5"/>`,
  power: `<path d="M10 14v-4h28v4"/><rect class="f" x="6" y="14" width="36" height="22" rx="3"/>
    <path class="a" d="m25 18-5 8h5l-2 7 6-9h-5z"/><circle cx="13" cy="39" r="3"/><circle cx="35" cy="39" r="3"/>
    <path class="o" d="M11 20v10m26-10v10"/>`,
  cosite: `<rect class="f" x="6" y="17" width="13" height="24" rx="2.5"/><rect class="f" x="29" y="17" width="13" height="24" rx="2.5"/>
    <path d="M10 17V6m23 11V8M9.5 22h6m17 0h6"/><path class="o" d="M9.5 28h6m17 0h6M9.5 33h6m17 0h6"/>
    <path class="a" d="m21 30 2-4 2 6 2-4"/><circle class="d" cx="10" cy="6" r="2"/><circle class="d" cx="33" cy="8" r="2"/>`,
  convert: `<rect class="f" x="5" y="9" width="38" height="12" rx="6"/><rect class="f" x="5" y="27" width="38" height="12" rx="6"/>
    <path class="a" d="M12 15h22m-5-4 5 4-5 4M36 33H14m5-4-5 4 5 4"/>`,
  ready: `<rect class="f" x="9" y="8" width="30" height="34" rx="3"/><rect x="18" y="5" width="12" height="6" rx="1.5"/>
    <path class="a" d="m14 19 3 3 5-5m-8 12 3 3 5-5"/><path class="o" d="M26 20h8m-8 10h8m-20 7h20"/>`,
  hf: `<path class="f" d="M4 16Q24 2 44 16v4Q24 7 4 20z"/><path class="g" d="M3 43c7-6 13-7 20-3 7-5 15-6 22 3z"/>
    <path d="M24 40V28m-9 0h18"/><path class="a t" d="M23 27 17 13m8 14 6-14"/><path class="a" d="M17 13l-5 25m19-25 5 25"/>
    <circle class="d" cx="12" cy="38" r="2.4"/><circle class="d" cx="36" cy="38" r="2.4"/>`,
  ipnet: `<rect class="f" x="5" y="6" width="11" height="8" rx="1.5"/><rect class="f" x="18.5" y="6" width="11" height="8" rx="1.5"/><rect class="f" x="32" y="6" width="11" height="8" rx="1.5"/>
    <path class="a" d="M10.5 14v6m13.5-6v6m13.5-6v6"/><rect class="f" x="6" y="20" width="36" height="8" rx="2"/><path class="o" d="M11 24h2m4 0h2m4 0h2m4 0h2"/>
    <path class="a" d="M24 28v6"/><circle class="f" cx="24" cy="38" r="5"/><circle cx="24" cy="38" r="5"/><path class="o" d="M21 38h6m-3-3v6"/>`,
  troubleshoot: `<rect class="f" x="6" y="16" width="14" height="25" rx="2.5"/><path d="M10 16V6m-.5 16h7"/><circle class="d" cx="10" cy="6" r="2"/>
    <circle class="f" cx="30" cy="24" r="9"/><circle cx="30" cy="24" r="9"/><path d="m36.5 30.5 6 6"/>
    <path class="a" d="M24.5 24h2.5l1.5-3 3 6 1.5-3h2.5"/>`,
};

/** A tool's picture as an SVG, or undefined when it has none. */
export function toolArt(id: string): string | undefined {
  const art = ART[id];
  return art && `<svg class="ta" viewBox="0 0 48 48" aria-hidden="true">${art}</svg>`;
}
