import { enhanceFields, withoutKeys } from "./fieldHelp";
import { antennaGuide } from "./helpText";
import type { Calculator } from ".";
import { CUT_ALLOWANCE, type ElementLength, bandPresets, cutLength, designs, elementLengths, findDesign, trimAmount } from "../lib/antenna";
import { cables, findCable } from "../lib/coax";
import { wavelengthM } from "../lib/fspl";
import { drawAntenna } from "./antennaDiagrams";
import { createPolarCharts } from "./antennaPolar";
import { pattern3d } from "../lib/antennaPattern";
import { type PatternScene, createPattern3d } from "./pattern3dView";
import { PANE_ICONS, bandButtons, fitStage, moveModeBar } from "./mapFirst";
import { rfIcon } from "../ui/rfIcons";
import { formatFeetInches, frequencyUnits, toHz, asFrequencyUnit } from "../lib/units";

const STORAGE_KEY = "rf-toolkit:antenna-length";
/** Whether the current overlay on the drawing is on, remembered apart from the inputs. */
const CURRENT_KEY = "rf-toolkit:antenna-current";
/** Whether the pattern shows in 3D (otherwise the 2D charts), remembered apart from the inputs. */
const VIEW_KEY = "rf-toolkit:antenna-view";
/** Below this stage width the drawing switches to its narrow layout, so it fits a phone without scrolling. */
const NARROW_STAGE = 560;

/** How each design stands in the 3D pattern view. */
const ANTENNA_POSE: Record<string, PatternScene["antenna"]> = {
  dipole: "horizontal",
  fullwave: "horizontal",
  efhw: "horizontal",
  groundplane: "ground",
  jungle292: "vertical",
  invertedv: "horizontal",
  "sloper-terminated": "horizontal",
  "sloper-tuner": "horizontal",
  fiveeighths: "ground",
  jpole: "vertical",
  loop: "loop",
};

const defaults: Record<string, string> = {
  freq: "146.52",
  freqUnit: "MHz",
  design: "dipole",
  factor: "0.95",
  cable: "rg-58",
};

const template = `
  <div class="lb-shell stage-page">
  <div class="lb-left">
    <section class="card">
      <div class="card-head"><h2 class="with-icon">${PANE_ICONS.tx}Antenna</h2></div>
      <div class="fields">
        <label>Frequency
          <span class="input-unit">
            <input name="freq" type="number" inputmode="decimal" step="any" min="0" />
            <select name="freqUnit">${Object.keys(frequencyUnits).map((u) => `<option>${u}</option>`).join("")}</select>
          </span>
        </label>
        <label>Antenna type
          <select name="design">${designs.map((d) => `<option value="${d.id}">${d.name}</option>`).join("")}</select>
        </label>
        <label data-show="cable">Coax
          <select name="cable">${cables.map((c) => `<option value="${c.id}">${c.name} (VF ${c.vf.toFixed(2)})</option>`).join("")}</select>
        </label>
        <label data-out="factorField"><span data-out="factorLabel"></span>
          <input name="factor" type="number" inputmode="decimal" step="0.01" min="0.5" max="1.1" />
        </label>
      </div>
      ${bandButtons(bandPresets)}
    </section>
  </div>

  <div class="lb-map lb-stage">
    <p class="error" data-out="error" hidden></p>
    <div class="antenna-diagram" data-out="diagramWrap">
      <button type="button" class="current-toggle" data-action="current" aria-pressed="true" title="Show where the current along the wire is strongest">Current</button>
      <div data-out="diagram"></div>
    </div>
    <section class="pattern-card" data-out="patternCard">
      <div class="pattern-head">
        <h3>Pattern</h3>
        <label class="view-switch"><span class="sw-2d">2D</span><input type="checkbox" role="switch" data-out="view3d" aria-label="Show the pattern in 3D" /><span class="switch-track"></span><span class="sw-3d">3D</span></label>
      </div>
      <div data-out="patterns"></div>
      <div data-out="polar"></div>
    </section>
  </div>

  <aside class="results lb-right">
    <section class="card">
      <div class="card-head">
        <h2 class="with-icon">${PANE_ICONS.pattern}<span data-out="designName"></span></h2>
        <button type="button" class="secondary" data-action="reset">Reset</button>
      </div>
      <table class="ledger cut-sheet">
        <thead><tr><th>Part</th><th class="num">Final</th><th class="num">Cut</th></tr></thead>
        <tbody data-out="cutSheet"></tbody>
      </table>
      <div class="cut-actions">
        <button type="button" class="secondary" data-action="copy">${rfIcon("file")}Copy</button>
        <button type="button" class="secondary" data-action="print">${rfIcon("download")}Print</button>
        <span class="note" data-out="copyStatus" role="status"></span>
      </div>
    </section>

    <section class="card" data-out="trimCard">
      <div class="card-head"><h2 class="with-icon">${PANE_ICONS.swr}Trim to tune</h2></div>
      <div class="fields">
        <label>Lowest SWR at
          <span class="input-unit">
            <input name="trimFreq" type="number" inputmode="decimal" step="any" min="0" />
            <span class="unit" data-out="trimUnit">MHz</span>
          </span>
        </label>
      </div>
      <ul class="trim-list" data-out="trim"></ul>
    </section>

    <section class="card">
      <table class="ledger geometry">
        <tbody>
          <tr><td>Free-space wavelength</td><td class="num mono" data-out="lambda"></td></tr>
          <tr><td>Feed point</td><td class="feed" data-out="feed"></td></tr>
        </tbody>
      </table>
    </section>
  </aside>
  </div>
`;

/** The saved inputs over the defaults, so a field added since still gets its default. */
function loadState(): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return { ...defaults, ...(typeof saved === "object" && saved ? saved : {}) };
  } catch {
    return { ...defaults };
  }
}

/** Remembers the inputs. */
function saveState(state: Record<string, string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage blocked: inputs just won't be remembered.
  }
}

/** A length in meters to three decimal places, or in centimeters below a meter. */
const metric = (m: number) =>
  m >= 1 ? `${m.toFixed(3)} m` : `${(m * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })} cm`;

/** A length as people cut it: feet and inches, then metric. */
const both = (m: number) => `${formatFeetInches(m)} (${metric(m)})`;

/** An element's name with its count, such as "Each leg ×2". */
const partName = (e: ElementLength) => `${e.name}${e.count > 1 ? ` ×${e.count}` : ""}`;

/** An element with a class and, optionally, text (set as text, never as markup). */
function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Whether the current overlay was last left on (it starts on). */
function currentOn(): boolean {
  try {
    return localStorage.getItem(CURRENT_KEY) !== "off";
  } catch {
    return true;
  }
}

export const antennaLengthCalculator: Calculator = {
  id: "antenna",
  title: "Antenna Planning Tool",
  shortTitle: "Antenna",
  // Builds the page: the to-scale drawing, the 3D and flat patterns, the cut
  // sheet with its trim helper, and the feed notes, all redrawn on every change.
  render() {
    const form = document.createElement("form");
    form.className = "calculator antenna-length map-first";
    form.innerHTML = template;
    form.addEventListener("submit", (e) => e.preventDefault());

    // A field in the form by its name.
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
    // A result element by its data-out name.
    const out = (name: string) => form.querySelector<HTMLElement>(`[data-out="${name}"]`)!;

    // Puts saved or default values into the form's fields.
    const fill = (values: Record<string, string>) => {
      // Skip names that no longer exist, such as a renamed field in old saved state.
      for (const [name, value] of Object.entries(values)) {
        const el = form.elements.namedItem(name);
        if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.value = value;
      }
    };
    fill(loadState());
    const pattern = createPattern3d();
    out("patterns").replaceWith(pattern.element);
    const polar = createPolarCharts();
    out("polar").replaceWith(polar.element);

    // The current overlay: on or off, remembered.
    const currentBtn = form.querySelector<HTMLButtonElement>('[data-action="current"]')!;
    // Shows or hides the current overlay and marks the button to match.
    const setCurrent = (on: boolean) => {
      currentBtn.setAttribute("aria-pressed", String(on));
      out("diagramWrap").classList.toggle("no-current", !on);
    };
    setCurrent(currentOn());
    currentBtn.addEventListener("click", () => {
      const on = currentBtn.getAttribute("aria-pressed") !== "true";
      setCurrent(on);
      try {
        localStorage.setItem(CURRENT_KEY, on ? "on" : "off");
      } catch {
        // Storage blocked: the choice lasts until the page closes.
      }
    });

    // The pattern: 2D charts unless the switch is on, remembered.
    const view3d = out("view3d") as HTMLInputElement;
    try {
      view3d.checked = localStorage.getItem(VIEW_KEY) === "3d";
    } catch {
      // Storage blocked: start in 2D.
    }
    let lastPattern: { field: NonNullable<ReturnType<typeof pattern3d>>; pose: PatternScene["antenna"] } | undefined;
    // Shows the last pattern in the chosen view; the other view is emptied so its animation stops.
    const showPattern = () => {
      const on = view3d.checked;
      out("patternCard").hidden = !lastPattern;
      pattern.show(on && lastPattern ? { field: lastPattern.field, antenna: lastPattern.pose } : undefined);
      polar.show(!on && lastPattern ? lastPattern.field : undefined, {
        ground: lastPattern?.pose === "ground",
        horizontalWire: lastPattern?.pose === "horizontal" || lastPattern?.pose === "loop",
      });
    };
    view3d.addEventListener("change", (e) => {
      e.stopPropagation();
      try {
        localStorage.setItem(VIEW_KEY, view3d.checked ? "3d" : "2d");
      } catch {
        // Storage blocked: the choice lasts until the page closes.
      }
      showPattern();
    });

    // What the copy and print buttons use: the last good design, frequency and lengths.
    let sheet: { title: string; lengths: ElementLength[]; feed: string; svg: string } | undefined;

    // Whether the stage is phone-narrow, and whether the drawing was last drawn that way.
    const isNarrow = () => {
      const w = form.querySelector<HTMLElement>(".lb-stage")!.clientWidth;
      return w > 0 && w < NARROW_STAGE;
    };
    let narrow = false;
    new ResizeObserver(() => {
      if (isNarrow() !== narrow) update();
    }).observe(form.querySelector<HTMLElement>(".lb-stage")!);

    // Reads the inputs, saves them, and redraws every result, or shows what to fix when an input isn't usable.
    const update = () => {
      const state: Record<string, string> = {};
      for (const name of Object.keys(defaults)) state[name] = field(name).value;
      saveState(state);

      const design = findDesign(field("design").value) ?? designs[0];
      const unit = asFrequencyUnit(field("freqUnit").value);
      const freqHz = toHz(Number.parseFloat(field("freq").value), unit);
      const factor = Number.parseFloat(field("factor").value);
      const isStub = design.id === "coaxstub";

      form.querySelector<HTMLElement>('[data-show="cable"]')!.hidden = !isStub;
      out("designName").textContent = design.name;
      out("factorLabel").textContent = design.factorLabel;
      out("trimUnit").textContent = unit;
      currentBtn.hidden = isStub;
      // Designs cut to exact lengths (long wires with a tuner or a resistor) have no factor and nothing to trim.
      const anyTuned = design.elements.some((e) => e.scaled !== false && !e.position);
      out("factorField").hidden = !anyTuned;
      out("trimCard").hidden = !anyTuned;

      const mhz = freqHz / 1e6;
      for (const chip of form.querySelectorAll<HTMLButtonElement>(".chip")) {
        chip.setAttribute("aria-pressed", String(Math.abs(Number(chip.dataset.mhz) - mhz) < 1e-6));
      }

      const problem = !(freqHz > 0)
        ? "Enter a frequency above zero."
        : !(factor > 0)
          ? `Enter a ${design.factorLabel.toLowerCase()} above zero.`
          : "";
      out("error").hidden = !problem;
      out("error").textContent = problem;
      if (problem) {
        sheet = undefined;
        out("cutSheet").replaceChildren();
        out("trim").replaceChildren();
        out("diagram").replaceChildren();
        out("diagramWrap").hidden = true;
        lastPattern = undefined;
        showPattern();
        out("lambda").textContent = "—";
        return;
      }

      const lengths = elementLengths(design, freqHz, factor);
      // The print sheet always gets the full-width drawing; the page gets the narrow one on a phone.
      const svg = drawAntenna(design.id, lengths);
      narrow = isNarrow();
      out("diagramWrap").hidden = !svg;
      out("diagram").innerHTML = narrow ? drawAntenna(design.id, lengths, 440) : svg;
      // The pattern, as flat charts or in 3D; a coax stub has none.
      const shape = pattern3d(design.id);
      lastPattern = shape ? { field: shape, pose: ANTENNA_POSE[design.id] ?? "horizontal" } : undefined;
      showPattern();

      // The cut sheet: one row per part, final length and the length to cut.
      out("cutSheet").replaceChildren(
        ...lengths.map((e, i) => {
          const tr = make("tr", "");
          tr.dataset.el = String(i);
          const name = make("td", "cut-part", partName(e));
          const final = make("td", "num mono", formatFeetInches(e.lengthM));
          final.append(make("span", "cut-sub", metric(e.lengthM)));
          const cut = make("td", "num mono", e.tuned ? formatFeetInches(cutLength(e)) : "—");
          if (e.tuned) cut.append(make("span", "cut-sub", metric(cutLength(e))));
          tr.append(name, final, cut);
          return tr;
        }),
      );

      // The trim helper: from where the SWR dips, how much to take off or add.
      const measuredHz = toHz(Number.parseFloat(field("trimFreq").value), unit);
      const tuned = lengths.filter((e) => e.tuned && !e.sum);
      if (!(measuredHz > 0)) {
        out("trim").replaceChildren(make("li", "trim-hint", "Enter where the SWR is lowest to see how much to trim."));
      } else if (Math.abs(measuredHz / freqHz - 1) > 0.3) {
        out("trim").replaceChildren(make("li", "trim-hint", `That's far from ${field("freq").value} ${unit}. Check the band, or the analyzer's span.`));
      } else {
        out("trim").replaceChildren(
          ...tuned.map((e) => {
            const d = trimAmount(cutLength(e), freqHz, measuredHz);
            const li = make("li", "");
            li.append(make("b", "", partName(e)));
            li.append(
              Math.abs(d) < 0.001
                ? document.createTextNode(" On frequency: leave it.")
                : document.createTextNode(` ${d > 0 ? "Take off" : "Add"} ${both(Math.abs(d))}${e.count > 1 ? (d > 0 ? " from each" : " to each") : ""}.`),
            );
            return li;
          }),
        );
      }

      const lambda = wavelengthM(freqHz);
      out("lambda").textContent = `${formatFeetInches(lambda)} · ${metric(lambda)}`;
      out("feed").textContent = design.feed;
      sheet = { title: `${design.name} · ${field("freq").value} ${unit}`, lengths, feed: design.feed, svg };
    };

    // Pointing at a cut sheet row lights up that part of the drawing, and the other way round.
    const highlight = (el: string | undefined) => {
      for (const x of form.querySelectorAll(".hl")) x.classList.remove("hl");
      if (el === undefined) return;
      for (const x of form.querySelectorAll(`[data-el="${el}"]`)) x.classList.add("hl");
    };
    out("cutSheet").addEventListener("pointerover", (e) => highlight((e.target as HTMLElement).closest<HTMLElement>("tr")?.dataset.el));
    out("cutSheet").addEventListener("pointerleave", () => highlight(undefined));
    out("diagram").addEventListener("pointerover", (e) => highlight((e.target as Element).closest<SVGElement>("[data-el]")?.dataset.el));
    out("diagram").addEventListener("pointerleave", () => highlight(undefined));

    // The cut sheet as plain text, for a message or notes.
    const sheetText = () =>
      sheet
        ? [
            sheet.title,
            ...sheet.lengths.map((e) => `${partName(e)}: ${e.tuned ? `cut ${both(cutLength(e))}, trim to ${both(e.lengthM)}` : both(e.lengthM)}`),
            `Feed: ${sheet.feed}`,
            `Tuned parts are cut ${Math.round(CUT_ALLOWANCE * 100)}% long, then trimmed to tune.`,
          ].join("\n")
        : "";
    form.querySelector('[data-action="copy"]')!.addEventListener("click", async () => {
      const status = out("copyStatus");
      try {
        await navigator.clipboard.writeText(sheetText());
        status.textContent = "Copied.";
      } catch {
        status.textContent = "Couldn't copy in this browser.";
      }
    });
    // Print: a one-page sheet with the drawing and the lengths, shown only to the printer.
    form.querySelector('[data-action="print"]')!.addEventListener("click", () => {
      if (!sheet) return;
      document.querySelector(".print-sheet")?.remove();
      const page = make("div", "print-sheet");
      page.append(make("h1", "", sheet.title));
      const drawing = make("div", "antenna-diagram no-current");
      drawing.innerHTML = sheet.svg;
      page.append(drawing);
      const table = make("table", "print-table");
      const head = make("tr", "");
      head.append(make("th", "", "Part"), make("th", "", "Final"), make("th", "", `Cut (${Math.round(CUT_ALLOWANCE * 100)}% long)`));
      table.append(head);
      for (const e of sheet.lengths) {
        const tr = make("tr", "");
        tr.append(make("td", "", partName(e)), make("td", "", both(e.lengthM)), make("td", "", e.tuned ? both(cutLength(e)) : "Exact"));
        table.append(tr);
      }
      page.append(table, make("p", "", `Feed: ${sheet.feed}`), make("p", "print-foot", "RF Toolkit"));
      document.body.append(page);
      // The sheet goes once printing is done (or cancelled).
      window.addEventListener("afterprint", () => page.remove(), { once: true });
      window.print();
    });

    // Switching design or cable resets the factor to the matching default.
    field("design").addEventListener("change", () => {
      const design = findDesign(field("design").value);
      if (!design) return;
      field("factor").value = String(
        design.id === "coaxstub" ? (findCable(field("cable").value)?.vf ?? design.defaultFactor) : design.defaultFactor,
      );
    });
    field("cable").addEventListener("change", () => {
      const cable = findCable(field("cable").value);
      if (cable) field("factor").value = String(cable.vf);
    });
    for (const chip of form.querySelectorAll<HTMLButtonElement>(".chip")) {
      chip.addEventListener("click", () => {
        const mhz = Number(chip.dataset.mhz);
        field("freqUnit").value = mhz >= 1000 ? "GHz" : "MHz";
        field("freq").value = String(mhz >= 1000 ? mhz / 1000 : mhz);
        update();
      });
    }
    form.querySelector('[data-action="reset"]')!.addEventListener("click", () => {
      fill(defaults);
      field("trimFreq").value = "";
      update();
    });

    form.addEventListener("input", update);
    form.addEventListener("change", update);
    update();
    enhanceFields(form, antennaGuide, withoutKeys(defaults, "factor"));
    moveModeBar(form);
    fitStage(form);
    return form;
  },
};
