import { rfIcon } from "./ui/rfIcons";
import { SET_ASIDE_EVENT } from "./lib/setAside";
import "./style.css";
import { registerSW } from "virtual:pwa-register";
import releaseNotes from "./releaseNotes.json";
import { showUpdateButton } from "./calculators/updatePanel";
import { setRegistration } from "./calculators/updateCheck";
import { calculators } from "./calculators";
import { renderHome } from "./calculators/home";
import { THEME_EVENT, isDarkTheme } from "./calculators/theme";
import { type CoordFormat, getCoordFormat, setCoordFormat } from "./lib/coords";
import { COORD_EVENT } from "./lib/coords";
import { startSky } from "./calculators/skyTheme";
import { startReadyFlag } from "./calculators/readyFlag";
import { expandShareHash } from "./lib/planCompress";
import { maybeStartTour } from "./calculators/tour";
import { planSessionBar, settlePlanSession } from "./calculators/planSession";
import { catchUnhandledErrors, pageErrorCard, showNotice } from "./calculators/appNotice";
import { watchStorageWrites } from "./calculators/storageWatch";
import { hideSplash, startSplash } from "./calculators/splash";

// The launch splash: a tap skips it; it fades once the first page shows.
startSplash();

// Errors no page handled get a notice instead of failing silently, and a save
// the browser refuses (storage full or blocked) gets one too.
catchUnhandledErrors();
watchStorageWrites();
// Saved work that couldn't be read was kept aside before the page started fresh.
window.addEventListener(SET_ASIDE_EVENT, () =>
  showNotice("set-aside", "Some saved work couldn't be read, so this page started fresh. The unreadable copy was kept and goes into App Health backups.", { once: true }),
);

// The pictures' sky: morning, afternoon or night, by the clock unless Settings picks one.
startSky();

// The dev branch's build lives under /beta/: mark it in the header and in the
// tab title, so it can't be mistaken for the stable site.
const beta = import.meta.env.BASE_URL.endsWith("/beta/");
const APP_NAME = beta ? "RF Toolkit Beta" : "RF Toolkit";
if (beta) document.querySelector(".brand")?.insertAdjacentHTML("beforeend", '<span class="beta-badge">Beta</span>');

// This build's version: the newest entry in the release notes when it was built.
const APP_VERSION = releaseNotes.releases[0]?.version ?? "";

// When a new version has downloaded, offer it instead of reloading on our own:
// a reload in the middle of planning would throw away what's on screen. An
// Update button appears in the top bar; it shows what changed, and reloads
// only when the user taps Update now.
const updateSW = registerSW({
  immediate: true,
  // Runs when a new version has downloaded and is waiting.
  onNeedRefresh() {
    showUpdateButton(() => updateSW(true), APP_VERSION);
  },
  // Kept for "Check for updates" (calculators/updateCheck.ts).
  onRegisteredSW(_url, registration) {
    setRegistration(registration);
  },
});

const app = document.querySelector<HTMLElement>("#app")!;
const toolNav = document.querySelector<HTMLElement>("#toolNav")!;
const toolName = document.querySelector<HTMLElement>("#toolName")!;

/**
 * Shows the page the address names after the "#", or the home page of tool
 * cards when it names none (or a tool that no longer exists), and updates the
 * header and the tab title to match. Runs on load and whenever the address changes.
 */
/** Counts page changes, so a tool that finishes loading after another was picked doesn't show. */
let showing = 0;

function show(): void {
  // A QR code's link carries the plan deflated ("#mesh?pz=…"): expand it to a
  // normal share link, which brings show() back with the plan to open.
  if (/^#[a-z]+\?pz=/.test(location.hash)) {
    void expandShareHash(location.hash).then((hash) => location.replace(hash ?? location.hash.split("?")[0]));
    return;
  }
  // A share link looks like "#mesh?plan=…"; the page reads the plan itself.
  const id = location.hash.slice(1).split("?")[0];
  // No tool named (or one that no longer exists): the home page of tool cards.
  const calc = calculators.find((c) => c.id === id || c.aliases?.includes(id));
  const shown = ++showing;
  document.body.classList.toggle("at-home", !calc);
  toolNav.hidden = !calc;
  toolName.textContent = calc?.title ?? "";
  document.querySelector("#settingsLink")?.toggleAttribute("aria-current", calc?.id === "settings");
  document.querySelector("#aboutLink")?.toggleAttribute("aria-current", calc?.id === "about");
  // The tool's code loads first (the old page stays up meanwhile); a page that
  // fails to load or open shows a card saying so, not a blank screen.
  void (async () => {
    try {
      // A plan's net left open in a tool comes back into the plan before another page shows.
      await settlePlanSession(calc?.id ?? "home");
      const tool = calc && (await calc.load());
      if (shown !== showing) return;
      app.replaceChildren(tool ? tool.render() : renderHome());
      const planBar = calc && planSessionBar(calc.id);
      if (planBar) app.prepend(planBar);
    } catch (err) {
      if (shown !== showing) return;
      console.error(err);
      app.replaceChildren(pageErrorCard(calc?.title ?? "The home page", err));
    }
    hideSplash();
    if (!calc) window.scrollTo(0, 0);
    // A first visit to the home page, Link, Coverage or Mesh gets a few skippable tips.
    maybeStartTour(calc?.id ?? "home");
  })();
  document.title = calc ? `${calc.title} · ${APP_NAME}` : APP_NAME;
}

// Coordinate display format, shared by every page with a location box.
const coordToggle = document.querySelector<HTMLElement>("#coordToggle")!;
// Shows which coordinate format is chosen on the header switch.
const markFormat = () => {
  for (const button of coordToggle.querySelectorAll<HTMLButtonElement>("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.format === getCoordFormat()));
  }
};
// The Settings tab changes the same format; keep the switch showing it.
window.addEventListener(COORD_EVENT, markFormat);
coordToggle.addEventListener("click", (e) => {
  const button = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-format]");
  if (!button) return;
  setCoordFormat(button.dataset.format as CoordFormat);
  markFormat();
  show();
});
markFormat();

// Light or dark. Follows the device until the user picks one.
const THEME_KEY = "rf-toolkit:theme";
const themeToggle = document.querySelector<HTMLButtonElement>("#themeToggle")!;
const deviceTheme = window.matchMedia("(prefers-color-scheme: dark)");
const SUN = rfIcon("sun");
const MOON = rfIcon("moon");
const isDark = isDarkTheme;
// Brings the header's theme button and the browser's toolbar color in line with
// the current light or dark theme, and tells the open page, so its map can switch
// to that theme's default layer and the antenna pattern can redraw in its colors.
const markTheme = () => {
  const dark = isDark();
  // The icon shows the theme a press switches to.
  themeToggle.innerHTML = dark ? SUN : MOON;
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  themeToggle.title = label;
  themeToggle.setAttribute("aria-label", label);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111110" : "#f4f4f2");
  window.dispatchEvent(new Event(THEME_EVENT));
};
themeToggle.addEventListener("click", () => {
  const next = isDark() ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
  markTheme();
});
deviceTheme.addEventListener("change", markTheme);
markTheme();

// iPhones show a decimal keypad with no minus key for inputmode="decimal", so a
// number box that can take a negative (antenna gain, sensitivity, dBm) drops it
// and gets the number-and-symbol keyboard instead. Boxes that can't go below
// zero keep the plain keypad. Watching the page covers boxes added later (node
// rows, the 3D site editor).
const allowNegatives = (root: ParentNode) => {
  for (const input of root.querySelectorAll<HTMLInputElement>('input[type="number"][inputmode]')) {
    const min = input.getAttribute("min");
    if (min === null || Number(min) < 0) input.removeAttribute("inputmode");
  }
};
new MutationObserver((records) => {
  for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLElement) allowNegatives(n);
}).observe(document.body, { childList: true, subtree: true });

window.addEventListener("hashchange", show);
show();

// The top bar's "Not ready" flag, when something the plans need offline is missing.
startReadyFlag();
