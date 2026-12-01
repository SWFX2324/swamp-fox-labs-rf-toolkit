// Short walkthroughs: the first time someone opens the home page, Link,
// Coverage or Mesh, a few tips point at the parts that matter. Each tip lights
// up its part of the page; Skip ends the tour, and either way it won't show
// again on that page. Settings can bring the tips back.

import { rfIcon } from "../ui/rfIcons";
import { escapeHtml } from "../lib/html";

/** One tip: what to point at (the first match that's showing) and what to say. */
interface Step {
  target: string;
  text: string;
}

const STEPS: Record<string, Step[]> = {
  home: [
    { target: ".home-group", text: "Pick a tool. Link, Coverage and Mesh plan over real terrain; the rest cover antennas, satellite and your station." },
    { target: 'a.tool-card[href="#ready"]', text: "Before you lose signal, run the Ready check to make sure maps and terrain are saved." },
    { target: "#settingsLink", text: "Units, coordinates and default radios are in Settings." },
  ],
  link: [
    { target: ".lb-map", text: "Tap the map to drop Site A, then Site B. Drag a pin to move it." },
    { target: 'details[data-pane="tx"]', text: "Set each radio: power, antenna, height and receiver sensitivity." },
    { target: ".lb-right .card", text: "The link budget and verdict update as you change anything." },
    { target: '.map-taskbar [aria-label="Save this view for offline"]', text: "Download saves the area on screen for offline use." },
    { target: 'details[data-pane="share"]', text: "Share sends the plan by link or QR code, or exports it to TAK." },
  ],
  plan: [
    { target: 'details[data-pane="nets"]', text: "Start with nets: add one, set its frequency and type, then add its stations." },
    { target: ".lb-map", text: "Each station is a site on the map. Drag one to move it; other nets can share it." },
    { target: ".lb-right .card", text: "Plan health: what each net is missing, co-site problems at each site, and offline terrain." },
  ],
  coverage: [
    { target: ".lb-map", text: "Tap the map to drop Site A. Add up to four more under More sites." },
    { target: '[data-action="run"]', text: "Run coverage analysis to shade where the site can reach and be heard." },
    { target: ".lb-right .card", text: "The results and legend show here." },
  ],
  mesh: [
    { target: 'details[data-pane="nodes"]', text: "Add nodes under Nodes, or tap the map to place them." },
    { target: 'details[data-pane="config"]', text: "Pick the radio. A preset with a rate ladder also shows data rates." },
    { target: ".lb-right .card", text: "Each link's margin, and whether the mesh holds together." },
    { target: 'details[data-pane="place"]', text: "Node placement finds the best spot for one more node." },
  ],
};

const SEEN_KEY = "rf-toolkit:tours-seen";

/** The pages whose tour has been shown. */
function seen(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Marks a page's tour as shown. */
function markSeen(page: string): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seen(), page])]));
  } catch {
    // Storage blocked: the tour may show again next time.
  }
}

/** Brings every page's tips back. */
export function resetTours(): void {
  try {
    localStorage.removeItem(SEEN_KEY);
  } catch {
    // Storage blocked: nothing was saved anyway.
  }
}

/** The first element matching a target that's on screen (not hidden, has a size). */
function find(selector: string): HTMLElement | undefined {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return undefined;
}

let active: (() => void) | undefined;

/** Starts a page's tour if it has one and it hasn't been shown. "home" is the home page. */
export function maybeStartTour(page: string): void {
  active?.();
  const steps = STEPS[page];
  if (!steps || seen().includes(page)) return;
  // Wait for the page (and its map) to lay out.
  const timer = window.setTimeout(() => run(page, steps), 700);
  active = () => clearTimeout(timer);
}

/** Runs a tour: a dimmed page with the current part lit, and a card with the tip. */
function run(page: string, steps: Step[]): void {
  const root = document.createElement("div");
  root.className = "tour";
  root.innerHTML = `<div class="tour-spot"></div>
    <div class="tour-card" role="dialog" aria-live="polite" aria-label="Tip">
      <p class="tour-text"></p>
      <div class="tour-foot">
        <span class="tour-count"></span>
        <button type="button" class="secondary" data-tour="skip">Skip</button>
        <button type="button" data-tour="next"></button>
      </div>
    </div>`;
  document.body.append(root);
  const spot = root.querySelector<HTMLElement>(".tour-spot")!;
  const card = root.querySelector<HTMLElement>(".tour-card")!;
  const next = root.querySelector<HTMLButtonElement>('[data-tour="next"]')!;
  let i = 0;
  let target: HTMLElement | undefined;

  // Puts the light on the target and the card beside it, kept on screen.
  const place = () => {
    const pad = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!target) {
      spot.hidden = true;
      card.style.left = `${Math.max(12, (vw - card.offsetWidth) / 2)}px`;
      card.style.top = `${Math.max(12, (vh - card.offsetHeight) / 2)}px`;
      return;
    }
    const r = target.getBoundingClientRect();
    // A part taller than the screen (the map) is lit only where it's showing.
    const top = Math.max(8, r.top - pad);
    const bottom = Math.min(vh - 8, r.bottom + pad);
    spot.hidden = false;
    spot.style.left = `${Math.max(4, r.left - pad)}px`;
    spot.style.top = `${top}px`;
    spot.style.width = `${Math.min(vw - 8, r.width + pad * 2)}px`;
    spot.style.height = `${Math.max(0, bottom - top)}px`;
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const below = bottom + 10;
    const above = top - 10 - h;
    const y = below + h <= vh - 8 ? below : above >= 8 ? above : Math.max(8, vh - h - 8);
    const x = Math.min(vw - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
    card.style.left = `${x}px`;
    card.style.top = `${y}px`;
  };

  // Shows step i: scrolls its part into view, then places the light and card.
  const show = () => {
    const step = steps[i];
    target = find(step.target);
    root.querySelector(".tour-text")!.innerHTML = escapeHtml(step.text);
    root.querySelector(".tour-count")!.textContent = `${i + 1} of ${steps.length}`;
    next.innerHTML = i === steps.length - 1 ? `${rfIcon("check")}Done` : "Next";
    // A part taller than the screen scrolls to its top; others to the middle.
    target?.scrollIntoView({ block: target.getBoundingClientRect().height > window.innerHeight * 0.6 ? "start" : "center" });
    requestAnimationFrame(place);
    next.focus({ preventScroll: true });
  };

  // Ends the tour and remembers it was shown.
  const end = () => {
    markSeen(page);
    root.remove();
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("hashchange", end);
    active = undefined;
  };
  // Escape skips; arrow right or Enter goes on.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") end();
  };
  next.addEventListener("click", () => {
    if (++i >= steps.length) end();
    else show();
  });
  root.querySelector('[data-tour="skip"]')!.addEventListener("click", end);
  window.addEventListener("resize", place);
  window.addEventListener("scroll", place, true);
  document.addEventListener("keydown", onKey);
  window.addEventListener("hashchange", end);
  active = end;
  show();
}
