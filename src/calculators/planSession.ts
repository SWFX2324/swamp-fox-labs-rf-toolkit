// A net from the plan, open in its tool. The tool's own saved work is set
// aside on the device, the net is written in its place, and the tool opens as
// usual with a plan bar on top. Leaving the tool (Back to plan, or any other
// page) brings the edits back into the plan and puts the tool's own work back.
//
// Which net is open lives in sessionStorage, so it ends with the tab. If the
// app closes mid-way, the set-aside work stays in localStorage and is put back
// (with the edits saved to the plan) the next time the app starts.

import { parseLatLon } from "../lib/geo";
import { escapeHtml } from "../lib/html";
import { loadPlan, savePlan } from "../lib/plan";
import { linkToPlan, meshToPlan, netToLink, netToMesh, siteLabel } from "../lib/planTools";
import { rfIcon } from "../ui/rfIcons";

// The tools' saved state, read through their own code. That code loads only
// when needed: it's already loaded when leaving the tool, and it loads here
// when a net was left open in a tab that has since closed.
const readLinkState = async () => (await import("./linkBudget")).readLinkState();
const readMeshState = async () => (await import("./mesh")).readMeshState();

export type PlanTool = "mesh" | "link";

interface Session {
  tool: PlanTool;
  netId: string;
  /** Link Analysis: the path's two sites, net control first. */
  a?: string;
  b?: string;
}

const SESSION_KEY = "rf-toolkit:plan-session";
const ASIDE_KEY = "rf-toolkit:plan-aside";
/** The keys each tool saves under, set aside while a net is open in it. */
const TOOL_KEYS: Record<PlanTool, string[]> = {
  mesh: ["rf-toolkit:mesh"],
  link: ["rf-toolkit:link-budget", "rf-toolkit:terrain"],
};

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

/** Reads JSON from storage, or undefined. */
function readJson<T>(get: () => string | null): T | undefined {
  try {
    const v = get();
    return v ? (JSON.parse(v) as T) : undefined;
  } catch {
    return undefined;
  }
}

const readSession = () => readJson<Session>(() => sessionStorage.getItem(SESSION_KEY));
const readAside = () => readJson<{ session: Session; saved: Record<string, string | null> }>(() => localStorage.getItem(ASIDE_KEY));

/** The net open in a tool, if that tool is the page named. */
export function planSessionFor(page: string): Session | undefined {
  const s = readSession();
  return s && s.tool === page && readAside() ? s : undefined;
}

/**
 * Opens a net in a tool: sets the tool's own work aside, writes the net in its
 * place, and goes to the tool. False when storage refuses.
 */
export async function openNetIn(tool: PlanTool, netId: string, a?: string, b?: string): Promise<boolean> {
  await endPlanSession();
  const plan = loadPlan(storage);
  const net = plan.nets.find((n) => n.id === netId);
  if (!net) return false;
  const session: Session = { tool, netId, ...(a && b ? { a, b } : {}) };
  try {
    const saved = Object.fromEntries(TOOL_KEYS[tool].map((k) => [k, localStorage.getItem(k)]));
    localStorage.setItem(ASIDE_KEY, JSON.stringify({ session, saved }));
    if (tool === "mesh") {
      localStorage.setItem("rf-toolkit:mesh", JSON.stringify(netToMesh(plan, net)));
    } else {
      if (!a || !b) throw new Error("no path");
      const state = netToLink(plan, net, a, b);
      localStorage.setItem("rf-toolkit:link-budget", JSON.stringify(state.settings));
      localStorage.setItem("rf-toolkit:terrain", JSON.stringify(state.pins));
    }
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    restoreAside();
    return false;
  }
  location.hash = `#${tool}`;
  return true;
}

/** Puts the tool's own work back and forgets the open net. */
function restoreAside(): void {
  const aside = readAside();
  try {
    if (aside) {
      for (const [k, v] of Object.entries(aside.saved)) {
        if (v === null) localStorage.removeItem(k);
        else localStorage.setItem(k, v);
      }
    }
    localStorage.removeItem(ASIDE_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage blocked: nothing was set aside to begin with.
  }
}

/** Brings the open net's edits back into the plan, then puts the tool's own work back. Does nothing when no net is open. */
export async function endPlanSession(): Promise<void> {
  const aside = readAside();
  if (!aside) {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Nothing to end.
    }
    return;
  }
  const { session } = aside;
  const plan = loadPlan(storage);
  if (plan.nets.some((n) => n.id === session.netId)) {
    if (session.tool === "mesh") {
      savePlan(storage, meshToPlan(plan, session.netId, await readMeshState()));
    } else if (session.a && session.b) {
      const pins = readJson<{ tx?: string; rx?: string }>(() => localStorage.getItem("rf-toolkit:terrain")) ?? {};
      const state = await readLinkState();
      savePlan(storage, linkToPlan(plan, session.netId, session.a, session.b, state, { tx: parseLatLon(pins.tx ?? ""), rx: parseLatLon(pins.rx ?? "") }));
    }
  }
  restoreAside();
}

/**
 * Before a page shows: a net left open in another tool (or in a tab that has
 * since closed) is brought back into the plan first.
 */
export async function settlePlanSession(page: string): Promise<void> {
  const aside = readAside();
  if (!aside) return;
  const s = readSession();
  if (!s || s.tool !== page || s.netId !== aside.session.netId) await endPlanSession();
}

/** The bar on top of a tool with a net open: which plan and net, and the way back. */
export function planSessionBar(page: string): HTMLElement | undefined {
  const s = planSessionFor(page);
  if (!s) return undefined;
  const plan = loadPlan(storage);
  const i = plan.nets.findIndex((n) => n.id === s.netId);
  if (i < 0) return undefined;
  const net = plan.nets[i];
  const what = s.a && s.b ? `${siteLabel(plan, s.b)} to net control (${siteLabel(plan, s.a)})` : `${net.members.length} stations`;
  const bar = document.createElement("div");
  bar.className = "plan-session";
  bar.innerHTML = `
    <span class="plan-session-icon">${rfIcon("sites")}</span>
    <span class="plan-session-text"><b>${escapeHtml(net.name || `Net ${i + 1}`)}</b> <span>${escapeHtml(plan.name || "Plan")} · ${escapeHtml(what)} · edits save to the plan</span></span>
    <button type="button" class="secondary" data-action="backToPlan">Back to plan</button>`;
  bar.querySelector("button")!.addEventListener("click", () => {
    void endPlanSession().then(() => (location.hash = "#plan"));
  });
  return bar;
}
