// The tools. Each tool's code loads when it's first opened, so starting the
// app (and the home page) doesn't load all of them; the offline worker keeps
// every one on the device, so they open offline too. The names here must match
// each tool's own (index.test.ts checks).

export interface Calculator {
  /** URL hash and tab id. */
  id: string;
  /** Older hashes that should still open this calculator. */
  aliases?: string[];
  title: string;
  /** Tab label on phones, where the full titles don't fit on one row. */
  shortTitle?: string;
  /** False for pages opened from the top bar instead of the tab row (Settings). */
  inTabBar?: boolean;
  render(): HTMLElement;
}

/** A tool as the app lists it: its names, and its code to load when opened. */
export type ToolEntry = Omit<Calculator, "render"> & { load: () => Promise<Calculator> };

export const calculators: ToolEntry[] = [
  { id: "plan", title: "Net Planner", load: () => import("./plan").then((m) => m.planCalculator) },
  { id: "hf", aliases: ["nvis"], title: "HF Planner", shortTitle: "HF", load: () => import("./hfPlanner").then((m) => m.hfPlannerCalculator) },
  { id: "link", aliases: ["fspl"], title: "VHF/UHF Link Planner", shortTitle: "Link", load: () => import("./linkBudget").then((m) => m.linkBudgetCalculator) },
  { id: "coverage", title: "VHF/UHF Coverage Planner", shortTitle: "Coverage", load: () => import("./coverage").then((m) => m.coverageCalculator) },
  { id: "mesh", title: "MANET Mesh Planner", shortTitle: "Mesh", load: () => import("./mesh").then((m) => m.meshCalculator) },
  { id: "cotm", title: "COTM Planner", shortTitle: "COTM", load: () => import("./cotm").then((m) => m.cotmCalculator) },
  { id: "satlink", title: "SatCom Planning Tool", shortTitle: "SatCom", load: () => import("./satLink").then((m) => m.satLinkCalculator) },
  { id: "sat", title: "SatCom Pointing Tool", shortTitle: "Pointing", load: () => import("./satPointing").then((m) => m.satPointingCalculator) },
  { id: "antenna", title: "Antenna Planning Tool", shortTitle: "Antenna", load: () => import("./antennaLength").then((m) => m.antennaLengthCalculator) },
  { id: "coax", title: "Cable Loss Tool", shortTitle: "Cable", load: () => import("./coaxLoss").then((m) => m.coaxLossCalculator) },
  { id: "power", title: "Power Requirements Tool", shortTitle: "Power", load: () => import("./powerPlan").then((m) => m.powerPlanCalculator) },
  { id: "cosite", title: "Interference Tool", shortTitle: "Interference", load: () => import("./cosite").then((m) => m.cositeCalculator) },
  { id: "ipnet", title: "IP Networks Tool", shortTitle: "IP", load: () => import("./ipNetworks").then((m) => m.ipNetworksCalculator) },
  { id: "convert", title: "Measurements Tool", shortTitle: "Measure", load: () => import("./converter").then((m) => m.converterCalculator) },
  { id: "troubleshoot", title: "Troubleshooter", shortTitle: "Troubleshooter", load: () => import("./troubleshoot").then((m) => m.troubleshootCalculator) },
  { id: "ready", title: "App Health", shortTitle: "Health", load: () => import("./readyCheck").then((m) => m.readyCheckCalculator) },
  { id: "settings", title: "Settings", inTabBar: false, load: () => import("./settings").then((m) => m.settingsCalculator) },
  { id: "about", title: "About", inTabBar: false, load: () => import("./about").then((m) => m.aboutCalculator) },
];
