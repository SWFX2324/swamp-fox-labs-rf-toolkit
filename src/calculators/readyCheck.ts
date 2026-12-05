// The Ready check page: one look before losing signal. Each line says whether
// that part will work offline, and the plans' lines link to the tool to fix them.

import { updateCheckHtml, wireUpdateCheck } from "./updateCheck";
import releaseNotes from "../releaseNotes.json";
import type { Calculator } from ".";
import { banner } from "./banner";
import { type ReadyReport, type ReadyRow, checkReadiness } from "./readiness";
import { rfIcon } from "../ui/rfIcons";
import { escapeHtml } from "../lib/html";
import { HF_MONTH_MB, hfPlanMonth, monthsAhead, saveHfMonths, savedHfMonths } from "../lib/hf/hfData";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Months listed in a row: "December, January and February". */
const monthList = (ms: number[]) => {
  const names = ms.map((m) => MONTHS[m - 1]!);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
};
/** The months to save: this one, the next two, and the HF Planner's. */
const wantedMonths = () => {
  const plan = (() => {
    try {
      return hfPlanMonth((k) => localStorage.getItem(k));
    } catch {
      return undefined;
    }
  })();
  const ahead = monthsAhead(3);
  return plan === undefined || ahead.includes(plan) ? ahead : [...ahead, plan];
};

/** The status mark for a line: a check, a warning, or a dash for nothing to check. */
const mark = (r: ReadyRow) =>
  r.status === "ok"
    ? `<span class="ready-mark ok" aria-label="OK">${rfIcon("check")}</span>`
    : r.status === "warn"
      ? `<span class="ready-mark warn" aria-label="${r.blocking ? "Needs fixing" : "Note"}">!</span>`
      : `<span class="ready-mark none" aria-label="Nothing to check">–</span>`;

/** One line: the mark, what it is, what was found, and a link to fix it. */
const row = (r: ReadyRow) => `
  <li class="ready-row ${r.status}">
    ${mark(r)}
    <span class="ready-text"><b>${escapeHtml(r.label)}</b> ${escapeHtml(r.text)}</span>
    ${r.href && r.status === "warn" ? `<a class="ready-go" href="${r.href}">Open ${escapeHtml(r.label)}${rfIcon("chevronRight")}</a>` : ""}
  </li>`;

/** The headline: ready, or how many things to fix, plus any notes. */
function verdict(report: ReadyReport): string {
  const notes = report.notes ? ` · ${report.notes} ${report.notes === 1 ? "note" : "notes"}` : "";
  return report.problems
    ? `<p class="ready-verdict warn">Not ready: ${report.problems} to fix${notes}</p>`
    : `<p class="ready-verdict ok">${rfIcon("check")}Ready to go offline${notes}</p>`;
}

export const readyCheckCalculator: Calculator = {
  id: "ready",
  title: "App Health",
  shortTitle: "Health",
  // Builds the page and runs the check; Check again runs it once more.
  render() {
    const page = document.createElement("div");
    page.className = "ready-page";
    page.innerHTML = `
      ${banner("App health", "Before you lose signal: is everything you need saved on this device?")}
      <div class="ready-body">
        <section class="card">
          <div data-out="verdict"><p class="ready-verdict">Checking…</p></div>
          <div class="ready-actions">
            <button type="button" class="secondary" data-action="again">${rfIcon("refresh")}Check again</button>
            <button type="button" class="secondary" data-action="persist" hidden>${rfIcon("shield")}Keep saved maps</button>
          </div>
          ${updateCheckHtml()}
        </section>
        <section class="card">
          <h2 class="ready-head">This device</h2>
          <ul class="ready-list" data-out="device"></ul>
        </section>
        <section class="card">
          <h2 class="ready-head">Your plans</h2>
          <ul class="ready-list" data-out="plans"></ul>
          <p class="ready-how">To save an area: open the tool, zoom out to show the whole plan, and tap Download on the map.</p>
        </section>
        <section class="card">
          <h2 class="ready-head">HF data</h2>
          <p class="ready-hf" data-out="hfSaved">Checking…</p>
          <div class="ready-actions">
            <button type="button" class="secondary" data-action="saveHf" hidden>${rfIcon("download")}<span data-out="hfLabel"></span></button>
          </div>
          <p class="note" data-out="hfStatus" role="status"></p>
        </section>
      </div>`;
    const out = (name: string) => page.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
    const persistBtn = page.querySelector<HTMLButtonElement>('[data-action="persist"]')!;
    wireUpdateCheck(page, releaseNotes.releases[0]?.version ?? "");

    // Runs the check and shows each line in its card.
    const run = async () => {
      const report = await checkReadiness();
      if (!page.isConnected && !page.parentElement) return;
      out("verdict").innerHTML = verdict(report);
      const device = new Set(["app", "update", "storage"]);
      out("device").innerHTML = report.rows.filter((r) => device.has(r.id)).map(row).join("");
      out("plans").innerHTML = report.rows.filter((r) => !device.has(r.id)).map(row).join("");
      persistBtn.hidden = !report.canPersist;
    };
    page.querySelector('[data-action="again"]')!.addEventListener("click", () => {
      out("verdict").innerHTML = '<p class="ready-verdict">Checking…</p>';
      void run();
    });
    // Asks the browser to keep saved maps; it may say no (some only agree for installed apps).
    persistBtn.addEventListener("click", async () => {
      await navigator.storage?.persist?.().catch(() => false);
      void run();
    });
    // HF data: which months are saved, and a button for the ones still to get.
    const hfBtn = page.querySelector<HTMLButtonElement>('[data-action="saveHf"]')!;
    let hfBusy = false;
    const showHf = async () => {
      const saved = await savedHfMonths();
      const todo = wantedMonths().filter((m) => !saved.includes(m));
      // Listed from this month on.
      const now = new Date().getMonth() + 1;
      const order = [...saved].sort((x, y) => ((x - now + 12) % 12) - ((y - now + 12) % 12));
      out("hfSaved").textContent = saved.length ? `Saved: ${monthList(order)}.` : "No months saved.";
      out("hfLabel").textContent = `Save ${todo.map((m) => MONTHS[m - 1]!.slice(0, 3)).join(", ")} (${Math.round(todo.length * HF_MONTH_MB)} MB)`;
      hfBtn.hidden = hfBusy || !todo.length;
    };
    hfBtn.addEventListener("click", async () => {
      const saved = await savedHfMonths();
      const todo = wantedMonths().filter((m) => !saved.includes(m));
      hfBusy = true;
      hfBtn.hidden = true;
      try {
        await saveHfMonths(todo, (m, i) => {
          out("hfStatus").textContent = `Saving ${MONTHS[m - 1]} (${i + 1} of ${todo.length})…`;
        });
        out("hfStatus").textContent = "";
      } catch {
        out("hfStatus").textContent = navigator.onLine ? "The download stopped. Try again." : "No connection. Try again when online.";
      }
      hfBusy = false;
      await showHf();
      void run();
    });
    void showHf();
    void run();
    return page;
  },
};
