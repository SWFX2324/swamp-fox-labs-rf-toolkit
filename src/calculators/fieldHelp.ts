import { rfIcon } from "../ui/rfIcons";
// Field help and Simple/Advanced mode, added to a page after it renders.
//
// - Every field listed in guide.help gets an ⓘ button beside its label that
//   opens a short explanation underneath.
// - Fields listed in guide.advanced are hidden in Simple mode. They keep
//   their values, so results don't change; if any differ from the page's
//   defaults, the mode bar says so and offers to show them.
// - The page's Reset button moves to the right of the mode bar, so it's in the
//   same place on every tool.
// The mode is one setting for the whole app.

export interface FieldGuide {
  /** Plain-language help for each field, by its input name. */
  help: Record<string, string>;
  /** Input names (their labels hide) or CSS selectors, hidden in Simple mode. */
  advanced?: string[];
}

type Mode = "simple" | "advanced";

const MODE_KEY = "rf-toolkit:mode";
const MODE_EVENT = "rf-toolkit:mode-change";
let helpCounter = 0;

/** The chosen field mode, Simple (the default) or Advanced. One setting for the whole app. */
export function getMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === "advanced" ? "advanced" : "simple";
  } catch {
    return "simple";
  }
}

/** Saves the field mode and tells every open page to show or hide its advanced fields. */
function setMode(mode: Mode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Storage blocked: the mode lasts until the page reloads.
  }
  window.dispatchEvent(new CustomEvent(MODE_EVENT));
}

/** Defaults minus fields the page sets by itself (so they don't read as "changed"). */
export function withoutKeys(values: Record<string, string>, ...keys: string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(values).filter(([k]) => !keys.includes(k)));
}

/** True when an advanced-field key is a CSS selector (starts with ".", "#" or "[") rather than an input name. */
const isSelector = (key: string) => /^[.#[]/.test(key);
/** The input or dropdown with this name inside root. */
const controlFor = (root: HTMLElement, name: string) =>
  root.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${CSS.escape(name)}"]`);

/** Wrap the label's leading text (or text element) so a button can sit beside it. */
function labelHead(label: HTMLLabelElement): HTMLElement {
  const existing = label.querySelector<HTMLElement>(":scope > .label-head");
  if (existing) return existing;
  const head = document.createElement("span");
  head.className = "label-head";
  const first = label.firstChild;
  if (first && (first.nodeType === Node.TEXT_NODE || (first instanceof HTMLElement && !first.querySelector("input, select")))) {
    if (first.nodeType === Node.TEXT_NODE) first.textContent = first.textContent?.trim() ?? "";
    label.insertBefore(head, first);
    head.append(first);
  } else {
    label.prepend(head);
  }
  return head;
}

/**
 * A label holding a help button would otherwise belong to that button (the
 * first control inside it): tapping the label's words opened the help, and the
 * box had no name. This ties the label to its box instead, names the box by
 * the label's words, and names a unit dropdown beside it ("Frequency unit").
 */
function tieLabel(label: HTMLLabelElement, head: HTMLElement): void {
  const [box, ...rest] = label.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select, textarea");
  if (!box) return;
  // The label's words, apart from the help button, in a span the box can point to.
  let words = head.querySelector<HTMLElement>(":scope > .label-words");
  if (!words) {
    words = document.createElement("span");
    words.className = "label-words";
    for (const n of [...head.childNodes]) if (!(n instanceof HTMLElement && n.classList.contains("help-btn"))) words.append(n);
    head.prepend(words);
  }
  words.id ||= `field-words-${++helpCounter}`;
  box.id ||= `field-box-${++helpCounter}`;
  label.htmlFor = box.id;
  box.setAttribute("aria-labelledby", words.id);
  const text = words.textContent?.trim() ?? "";
  for (const other of rest) if (!other.hasAttribute("aria-label") && !other.hasAttribute("aria-labelledby")) other.setAttribute("aria-label", `${text} unit`);
}

/**
 * Adds field help and the Simple/Advanced switch to a rendered page (see the
 * top of this file). defaults are the values the advanced fields start with,
 * so the page can say when a hidden field has been changed.
 */
export function enhanceFields(root: HTMLElement, guide: FieldGuide, defaults: Record<string, string> = {}): void {
  // Help buttons.
  for (const [name, text] of Object.entries(guide.help)) {
    const label = controlFor(root, name)?.closest("label");
    if (!label || label.querySelector(":scope > .label-head .help-btn")) continue;
    const head = labelHead(label);
    const id = `field-help-${++helpCounter}`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "help-btn";
    button.innerHTML = rfIcon("info");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", id);
    button.setAttribute("aria-label", `What is ${head.textContent?.trim() || "this"}?`);
    const help = document.createElement("span");
    help.className = "field-help";
    help.id = id;
    help.hidden = true;
    help.textContent = text;
    head.append(button);
    label.append(help);
    tieLabel(label, head);
    button.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const open = help.hidden;
      help.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
    });
  }

  // Simple/Advanced.
  const keys = guide.advanced ?? [];
  const reset = root.querySelector<HTMLElement>('[data-action="reset"]');
  if (!keys.length && !reset) return;
  const hideable = keys.flatMap((key) =>
    isSelector(key)
      ? [...root.querySelectorAll<HTMLElement>(key)]
      : [controlFor(root, key)?.closest<HTMLElement>("label")].filter((el): el is HTMLElement => !!el),
  );

  const bar = document.createElement("div");
  bar.className = "mode-bar";
  bar.innerHTML = `
    ${keys.length ? `<div class="seg" role="group" aria-label="Fields to show">
      <button type="button" data-mode="simple">Simple</button>
      <button type="button" data-mode="advanced">Advanced</button>
    </div>` : ""}
    ${root.querySelector(".results") ? `<button type="button" class="secondary jump-btn">Results ${rfIcon("arrowDown")}</button>` : ""}
    <span class="mode-note" hidden></span>`;
  root.prepend(bar);
  bar.querySelector(".jump-btn")?.addEventListener("click", () => root.querySelector(".results")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  const note = bar.querySelector<HTMLElement>(".mode-note")!;
  if (reset) note.before(reset);

  // The labels of hidden advanced fields whose values differ from their defaults.
  const changedAdvanced = () =>
    keys
      .filter((key) => !isSelector(key) && key in defaults)
      .filter((key) => {
        const control = controlFor(root, key);
        return control && control.value !== defaults[key];
      })
      .map((key) => {
        // The label's own words, without the ⓘ button's letter.
        const head = controlFor(root, key)?.closest("label")?.querySelector(".label-head");
        const words = head ? [...head.childNodes].filter((n) => !(n instanceof HTMLElement && n.classList.contains("help-btn"))) : [];
        return words.map((n) => n.textContent).join("").trim() || key;
      });

  // Shows or hides the advanced fields for the current mode, marks the selected
  // mode button, and updates the note about changed hidden fields.
  const refresh = () => {
    const mode = getMode();
    for (const el of hideable) el.classList.toggle("mode-hidden", mode === "simple");
    // For parts a page adds later, such as list rows, which CSS hides by this.
    root.dataset.mode = mode;
    for (const b of bar.querySelectorAll<HTMLButtonElement>("button[data-mode]")) {
      b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    }
    const changed = mode === "simple" ? changedAdvanced() : [];
    note.hidden = !changed.length;
    if (changed.length) {
      note.innerHTML = "";
      note.append(
        `${changed.length} hidden ${changed.length === 1 ? "setting is" : "settings are"} changed from the default and still ${changed.length === 1 ? "applies" : "apply"}: ${changed.join(", ")}. `,
      );
      const show = document.createElement("button");
      show.type = "button";
      show.className = "link-btn";
      show.textContent = "Show them";
      show.addEventListener("click", () => setMode("advanced"));
      note.append(show);
    }
  };

  bar.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-mode]");
    if (b) setMode(b.dataset.mode as Mode);
  });
  // Keep the "changed" note current as values change.
  root.addEventListener("input", refresh);
  root.addEventListener("change", refresh);
  // Follows a mode change made on any page; stops listening once this page is gone.
  const onModeChange = () => {
    if (!root.isConnected) {
      window.removeEventListener(MODE_EVENT, onModeChange);
      return;
    }
    refresh();
  };
  window.addEventListener(MODE_EVENT, onModeChange);
  refresh();
}
