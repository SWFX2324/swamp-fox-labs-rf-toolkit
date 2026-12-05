// App-wide notices: a bar at the bottom of the screen for problems a page
// can't show itself (an unexpected error, storage that won't save), and the
// card a page shows in place of itself when it fails to open.

import { rfIcon } from "../ui/rfIcons";

/** Notices marked once that have shown this page load, by id. */
const shown = new Set<string>();

/**
 * Shows a notice unless one with this id is already up; with once, only the
 * first time this page load. With reload, it offers a Reload button.
 */
export function showNotice(id: string, text: string, { reload = false, once = false } = {}): void {
  if (typeof document === "undefined" || shown.has(id) || document.querySelector(`.app-notice[data-id="${id}"]`)) return;
  if (once) shown.add(id);
  let stack = document.querySelector<HTMLElement>(".app-notices");
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "app-notices";
    stack.setAttribute("role", "status");
    document.body.append(stack);
  }
  const bar = document.createElement("div");
  bar.className = "app-notice";
  bar.dataset.id = id;
  bar.innerHTML = `<p></p>${reload ? '<button type="button" data-act="reload">Reload</button>' : ""}<button type="button" class="app-notice-close" data-act="close" aria-label="Dismiss">${rfIcon("close")}</button>`;
  bar.querySelector("p")!.textContent = text;
  bar.addEventListener("click", (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "reload") location.reload();
    if (act === "close") bar.remove();
  });
  stack.append(bar);
}

/** What a page shows instead of itself when it fails to open. */
export function pageErrorCard(title: string, err: unknown): HTMLElement {
  const card = document.createElement("section");
  card.className = "card page-error";
  card.innerHTML = `
    <h2>${title} didn't open</h2>
    <p>Something went wrong on this page. Your saved plans are safe. Reload to try again, or go back to the home page.</p>
    <p class="note" data-out="detail"></p>
    <div class="page-error-actions">
      <button type="button" data-act="reload">Reload</button>
      <a href="#">Home</a>
    </div>`;
  card.querySelector<HTMLElement>('[data-out="detail"]')!.textContent = `Error: ${errorMessage(err)}`;
  card.querySelector('[data-act="reload"]')!.addEventListener("click", () => location.reload());
  return card;
}

/** An error's message, or the thing itself as text. */
export const errorMessage = (err: unknown) => (err instanceof Error ? err.message || err.name : String(err));

/** Errors that aren't the app's: stopped requests, browser layout noise, and other sites' scripts. */
function ignorable(err: unknown, source?: string): boolean {
  if (err instanceof Error && err.name === "AbortError") return true;
  const msg = errorMessage(err);
  if (/ResizeObserver loop/i.test(msg)) return true;
  if (source && !source.startsWith(location.origin)) return true;
  // Extensions and cross-origin scripts show up as a bare "Script error."
  return msg === "Script error." || msg === "";
}

/** Catches errors no page handled, so a stuck "Calculating…" at least gets a message. */
export function catchUnhandledErrors(): void {
  const report = (err: unknown) =>
    showNotice("unhandled", `Something went wrong: ${errorMessage(err)}. If the page stopped working, reload it.`, { reload: true });
  window.addEventListener("error", (e) => {
    if (!ignorable(e.error ?? e.message, e.filename || undefined)) report(e.error ?? e.message);
  });
  window.addEventListener("unhandledrejection", (e) => {
    if (!ignorable(e.reason)) report(e.reason);
  });
}
