// The Co-site check: list the radios at one position and see which
// intermodulation products, harmonics or close transmitters land on a
// receiver. Recalculates as you type; the list is remembered.

import type { Calculator } from ".";
import { banner } from "./banner";
import { type Hit, type SiteRadio, cositeHits, radioLetter } from "../lib/intermod";
import { escapeHtml } from "../lib/html";
import { rfIcon } from "../ui/rfIcons";

const STORAGE_KEY = "rf-toolkit:cosite";
const MAX_RADIOS = 12;

/** One radio as typed: every field a string, so a half-typed number survives. */
interface RadioRow {
  name: string;
  tx: string;
  rx: string;
  width: string;
}

const blank = (): RadioRow => ({ name: "", tx: "", rx: "", width: "12.5" });

/** The saved radios, or three blank rows. */
function load(): RadioRow[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (Array.isArray(raw) && raw.length) {
      return raw.slice(0, MAX_RADIOS).map((r) => ({
        name: String(r?.name ?? "").slice(0, 30),
        tx: String(r?.tx ?? ""),
        rx: String(r?.rx ?? ""),
        width: String(r?.width ?? "12.5"),
      }));
    }
  } catch {
    // Unreadable: start fresh.
  }
  return [blank(), blank(), blank()];
}

/** Remembers the radios. */
function save(rows: RadioRow[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch {
    // Storage blocked: the list lasts until the page closes.
  }
}

/** A row as numbers for the check; receive left blank means simplex. */
const toRadio = (r: RadioRow): SiteRadio => {
  const tx = Number.parseFloat(r.tx);
  const rx = r.rx.trim() === "" ? tx : Number.parseFloat(r.rx);
  return { name: r.name, txMHz: tx, rxMHz: rx, widthKHz: Number.parseFloat(r.width) };
};

/** A frequency to the nearest 0.1 kHz. */
export const mhz = (f: number) => f.toFixed(4).replace(/0+$/, "").replace(/\.$/, ".0");

/** What kind of hit it is, in words. */
export function kindWords(h: Hit): string {
  if (h.kind === "spacing") return Math.abs(h.offsetKHz) <= 1 ? "Transmits on this receive frequency" : `Transmitter ${mhz(Math.abs(h.offsetKHz) / 1000)} MHz from this receiver`;
  if (h.kind === "harmonic") return `${h.order === 2 ? "2nd" : "3rd"} harmonic`;
  return `${h.order === 2 ? "2nd" : h.order === 3 ? "3rd" : "5th"}-order intermod`;
}

/** How far off the receive channel the product sits. */
export const offWords = (h: Hit) => (Math.abs(h.offsetKHz) < 0.05 ? "on channel" : `${Math.abs(h.offsetKHz).toFixed(1)} kHz off`);

export const cositeCalculator: Calculator = {
  id: "cosite",
  title: "Interference Planner",
  shortTitle: "Interference",
  // Builds the radio list and the results, recalculated on every change.
  render() {
    const page = document.createElement("div");
    page.className = "cs-page";
    page.innerHTML = `
      ${banner("Interference Planner", "Radios at one position: which mixing products, harmonics or close transmitters land on a receiver.")}
      <section class="card">
        <div class="cs-head"><h2>Radios at this site</h2><span class="cs-units">MHz · kHz</span></div>
        <div class="cs-labels" aria-hidden="true"><span></span><span>Name</span><span>TX</span><span>RX</span><span>Width</span><span></span></div>
        <div class="cs-rows" data-out="rows"></div>
        <button type="button" class="secondary" data-action="add">${rfIcon("sparkle")}Add radio</button>
      </section>
      <section class="card">
        <div data-out="verdict"></div>
        <ul class="cs-hits" data-out="hits"></ul>
      </section>`;
    const out = (name: string) => page.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
    let rows = load();

    // Redraws the results from the rows.
    const recompute = () => {
      save(rows);
      const radios = rows.map(toRadio);
      const usable = radios.filter((r) => r.txMHz > 0 && r.rxMHz > 0 && r.widthKHz > 0).length;
      if (usable < 2) {
        out("verdict").innerHTML = '<p class="cs-verdict">Enter at least two radios.</p>';
        out("hits").replaceChildren();
        return;
      }
      const hits = cositeHits(radios);
      const likely = hits.filter((h) => h.level === "likely").length;
      const possible = hits.length - likely;
      out("verdict").innerHTML = hits.length
        ? `<p class="cs-verdict ${likely ? "bad" : "warn"}">${likely ? `${likely} likely` : ""}${likely && possible ? " · " : ""}${possible ? `${possible} to check` : ""}</p>`
        : `<p class="cs-verdict ok">${rfIcon("check")}No problems found</p>`;
      const name = (i: number) => `${radioLetter(i)}${rows[i].name.trim() ? ` · ${escapeHtml(rows[i].name.trim())}` : ""}`;
      out("hits").innerHTML = hits
        .map(
          (h) => `
        <li class="cs-hit ${h.level}">
          <span class="cs-level">${h.level === "likely" ? "Likely" : "Check"}</span>
          <div>
            <b>${name(h.victim)} receive ${mhz(radios[h.victim].rxMHz)}</b>
            <p>${kindWords(h)}${h.kind === "spacing" ? ` (${name(h.sources[0])})` : `: ${h.formula} = ${mhz(h.productMHz)} MHz, ${offWords(h)}`}</p>
          </div>
        </li>`,
        )
        .join("");
    };

    // Redraws the radio rows from the list.
    const renderRows = () => {
      out("rows").innerHTML = rows
        .map(
          (r, i) => `
        <div class="cs-row" data-i="${i}">
          <span class="cs-letter">${radioLetter(i)}</span>
          <input data-f="name" type="text" maxlength="30" placeholder="Name" aria-label="Radio ${radioLetter(i)} name" value="${escapeHtml(r.name)}" />
          <label class="cs-f"><span>TX MHz</span><input data-f="tx" type="number" inputmode="decimal" step="any" min="0" aria-label="Radio ${radioLetter(i)} transmit MHz" value="${escapeHtml(r.tx)}" /></label>
          <label class="cs-f"><span>RX MHz</span><input data-f="rx" type="number" inputmode="decimal" step="any" min="0" placeholder="Same" aria-label="Radio ${radioLetter(i)} receive MHz (blank for the same as transmit)" value="${escapeHtml(r.rx)}" /></label>
          <label class="cs-f"><span>Width kHz</span><input data-f="width" type="number" inputmode="decimal" step="any" min="0" aria-label="Radio ${radioLetter(i)} channel width kHz" value="${escapeHtml(r.width)}" /></label>
          <button type="button" class="secondary icon-btn" data-action="remove" aria-label="Remove radio ${radioLetter(i)}">${rfIcon("close")}</button>
        </div>`,
        )
        .join("");
      page.querySelector<HTMLButtonElement>('[data-action="add"]')!.disabled = rows.length >= MAX_RADIOS;
    };

    out("rows").addEventListener("input", (e) => {
      const input = e.target as HTMLInputElement;
      const i = Number(input.closest<HTMLElement>(".cs-row")?.dataset.i);
      const f = input.dataset.f as keyof RadioRow | undefined;
      if (!f || !rows[i]) return;
      rows[i][f] = input.value;
      recompute();
    });
    out("rows").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action="remove"]');
      if (!b) return;
      const i = Number(b.closest<HTMLElement>(".cs-row")?.dataset.i);
      rows.splice(i, 1);
      if (!rows.length) rows = [blank()];
      renderRows();
      recompute();
    });
    page.querySelector('[data-action="add"]')!.addEventListener("click", () => {
      if (rows.length >= MAX_RADIOS) return;
      rows.push(blank());
      renderRows();
      recompute();
      out("rows").querySelector<HTMLInputElement>(".cs-row:last-child input")?.focus();
    });
    renderRows();
    recompute();
    return page;
  },
};
