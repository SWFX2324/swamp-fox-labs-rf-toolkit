// The Ready check page: one look before losing signal. Each line says whether
// that part will work offline, and the plans' lines link to the tool to fix them.

import { updateCheckHtml, wireUpdateCheck } from "./updateCheck";
import releaseNotes from "../releaseNotes.json";
import type { Calculator } from ".";
import { banner } from "./banner";
import { type ReadyReport, type ReadyRow, checkReadiness } from "./readiness";
import { rfIcon } from "../ui/rfIcons";
import { escapeHtml } from "../lib/html";
import { saveTiles } from "./offlineControl";
import { twoTap } from "./twoTap";
import { SELF_TEST_LABELS, type TestResult, runSelfTest } from "./selfTest";
import { CLOCK_TOLERANCE_MS, checkClock, describeOffset } from "../lib/clock";
import { type Backup, LAST_BACKUP_KEY, backupItems, daysAgo, makeBackup, readBackup, restoreBackup } from "../lib/backup";
import { IMAGERY_CACHE, LAND_COVER_CACHE, type OfflineTile } from "../lib/offlineArea";
import { HF_MONTH_MB, hfPlanMonth, monthsAhead, saveHfMonths, savedHfMonths } from "../lib/hf/hfData";

/** Rough size of a download, bytes, by the cache each tile goes in. */
const tileBytes = (t: OfflineTile) => (t.cache === IMAGERY_CACHE ? 13_000 : t.cache === LAND_COVER_CACHE ? 6_000 : 110_000);
const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;
/** hh:mm:ss of a date, in UTC or local time. */
const hms = (d: Date, utc: boolean) => [utc ? d.getUTCHours() : d.getHours(), utc ? d.getUTCMinutes() : d.getMinutes(), utc ? d.getUTCSeconds() : d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
/** A self-test line, or one waiting to run. */
const testRow = (label: string, r: TestResult | undefined, running: boolean) =>
  row({ id: label, label, status: r?.status ?? "none", text: r?.text ?? (running ? "Testing…" : "Not run."), blocking: false });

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
            <button type="button" data-action="saveAll" hidden>${rfIcon("download")}<span data-out="saveAllLabel"></span></button>
            <button type="button" class="secondary" data-action="stopAll" hidden>Stop</button>
            <button type="button" class="secondary" data-action="again">${rfIcon("refresh")}Check again</button>
            <button type="button" class="secondary" data-action="persist" hidden>${rfIcon("shield")}Keep saved maps</button>
          </div>
          <p class="note" data-out="saveAllStatus" role="status"></p>
          ${updateCheckHtml()}
        </section>
        <section class="card">
          <h2 class="ready-head">This device</h2>
          <ul class="ready-list" data-out="device"></ul>
          <ul class="ready-list ready-clock" data-out="clock"></ul>
          <p class="ready-time mono" data-out="time"></p>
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
        <section class="card">
          <h2 class="ready-head">Self-test</h2>
          <ul class="ready-list" data-out="tests">${SELF_TEST_LABELS.map((l) => testRow(l, undefined, false)).join("")}</ul>
          <div class="ready-actions">
            <button type="button" class="secondary" data-action="selfTest">${rfIcon("check")}Run self-test</button>
          </div>
        </section>
        <section class="card">
          <h2 class="ready-head">Backup</h2>
          <p class="ready-hf" data-out="lastBackup"></p>
          <div class="ready-actions">
            <button type="button" class="secondary" data-action="backup">${rfIcon("download")}Back up</button>
            <button type="button" class="secondary" data-action="restore">${rfIcon("refresh")}Restore</button>
            <button type="button" data-action="restoreGo" hidden>Replace this device's data</button>
            <input type="file" accept=".json,application/json" data-action="restoreFile" hidden />
          </div>
          <p class="note" data-out="backupStatus" role="status"></p>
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
      lastReport = report;
      showSaveAll();
    };

    // ---- Save everything: every tile and HF month the plans still need ----
    const saveAllBtn = page.querySelector<HTMLButtonElement>('[data-action="saveAll"]')!;
    const stopAllBtn = page.querySelector<HTMLButtonElement>('[data-action="stopAll"]')!;
    let lastReport: Awaited<ReturnType<typeof checkReadiness>> | undefined;
    let saving: AbortController | undefined;
    const showSaveAll = () => {
      const r = lastReport;
      const bytes = (r?.missing ?? []).reduce((sum, t) => sum + tileBytes(t), 0) + (r?.hfMissing ? HF_MONTH_MB * 1e6 : 0);
      out("saveAllLabel").textContent = `Save everything (${mb(bytes)})`;
      saveAllBtn.hidden = !!saving || !bytes;
    };
    saveAllBtn.addEventListener("click", async () => {
      const r = lastReport;
      if (!r || saving) return;
      const controller = new AbortController();
      saving = controller;
      saveAllBtn.hidden = true;
      stopAllBtn.hidden = false;
      void navigator.storage?.persist?.().catch(() => false);
      const status = out("saveAllStatus");
      let failed = 0;
      try {
        if (r.missing.length) {
          status.textContent = `Saving 0 of ${r.missing.length} tiles…`;
          failed = await saveTiles(r.missing, controller.signal, (done) => {
            status.textContent = `Saving ${done} of ${r.missing.length} tiles…`;
          });
        }
        if (r.hfMissing && !controller.signal.aborted) {
          status.textContent = `Saving ${MONTHS[r.hfMissing - 1]} HF data…`;
          await saveHfMonths([r.hfMissing]);
        }
        status.textContent = controller.signal.aborted
          ? "Stopped. Anything already saved stays saved."
          : failed
            ? `${failed} tiles couldn't be saved. Try again with a better connection.`
            : "";
      } catch {
        status.textContent = navigator.onLine ? "The download stopped. Try again." : "No connection. Try again when online.";
      }
      saving = undefined;
      stopAllBtn.hidden = true;
      void showHf();
      void run();
    });
    stopAllBtn.addEventListener("click", () => saving?.abort());

    // ---- Clock: offset from real time, and the time now ----
    let offset: number | undefined;
    let clockChecked = false;
    let clockHtml = "";
    const showClock = () => {
      const now = new Date();
      const zone = -now.getTimezoneOffset() / 60;
      const local = `${hms(now, false)} (UTC${zone >= 0 ? "+" : "−"}${Math.abs(zone)})`;
      const status = offset === undefined ? "none" : Math.abs(offset) >= CLOCK_TOLERANCE_MS ? "warn" : "ok";
      const text =
        offset === undefined
          ? clockChecked ? "Can't check the time offline." : "Checking…"
          : status === "warn"
            ? `${describeOffset(offset)}. Set the date and time to automatic in the device's settings.`
            : "Right to within 2 s.";
      const html = row({ id: "clock", label: "Clock", status, text, blocking: false });
      if (clockHtml !== html) out("clock").innerHTML = clockHtml = html;
      out("time").textContent = `UTC ${hms(now, true)} · Local ${local}`;
    };
    const clockTimer = setInterval(() => {
      if (!page.isConnected) return clearInterval(clockTimer);
      showClock();
    }, 1000);
    void checkClock(`${import.meta.env.BASE_URL}index.html`).then((o) => {
      offset = o;
      clockChecked = true;
      showClock();
    });
    showClock();

    // ---- Self-test ----
    const testBtn = page.querySelector<HTMLButtonElement>('[data-action="selfTest"]')!;
    testBtn.addEventListener("click", async () => {
      testBtn.disabled = true;
      await runSelfTest((results) => {
        out("tests").innerHTML = SELF_TEST_LABELS.map((l, i) => testRow(l, results[i], true)).join("");
      });
      testBtn.disabled = false;
    });

    // ---- Backup and restore ----
    const version = releaseNotes.releases[0]?.version ?? "";
    const showBackup = () => {
      let last: string | null = null;
      try {
        last = localStorage.getItem(LAST_BACKUP_KEY);
      } catch {
        // Storage blocked.
      }
      out("lastBackup").textContent = last ? `Last backup: ${daysAgo(last)}.` : "No backup yet.";
    };
    showBackup();
    page.querySelector('[data-action="backup"]')!.addEventListener("click", () => {
      const b = makeBackup(localStorage, version);
      const blob = new Blob([JSON.stringify(b)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `rf-toolkit-backup-${b.savedAt.slice(0, 10)}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      localStorage.setItem(LAST_BACKUP_KEY, b.savedAt);
      out("backupStatus").textContent = `Saved ${a.download}. Keep it off this device too.`;
      showBackup();
    });
    const fileInput = page.querySelector<HTMLInputElement>('[data-action="restoreFile"]')!;
    const goBtn = page.querySelector<HTMLButtonElement>('[data-action="restoreGo"]')!;
    let picked: Backup | undefined;
    page.querySelector('[data-action="restore"]')!.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (!file) return;
      const b = readBackup(await file.text());
      if (typeof b === "string") {
        picked = undefined;
        goBtn.hidden = true;
        out("backupStatus").textContent = b;
        return;
      }
      picked = b;
      goBtn.hidden = false;
      const when = b.savedAt ? new Date(b.savedAt).toLocaleDateString() : "an unknown date";
      out("backupStatus").textContent = `Backup from ${when}, ${backupItems(b)} items. Restoring replaces this device's plans and settings.`;
    });
    twoTap(goBtn, "Tap again to replace", () => {
      if (!picked) return;
      restoreBackup(localStorage, picked);
      location.reload();
    });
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
