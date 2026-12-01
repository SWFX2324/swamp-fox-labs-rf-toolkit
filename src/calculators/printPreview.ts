// Print preview: the sheet shown as paper pages over the app, with Print and
// Close. Pages are laid out at letter width and scaled down to fit a phone, so
// what you see is what the printer gets. Print hands the same pages to the
// browser's print; the preview stays open until closed.

import { rfIcon } from "../ui/rfIcons";

/** Letter paper width in CSS pixels (8.5 in at 96 per inch). */
const PAGE_W = 816;

/** Shows pages as a print preview. Each page prints on its own sheet. */
export function printPreview(title: string, pages: HTMLElement[]): void {
  document.querySelector(".print-preview")?.remove();
  const box = document.createElement("div");
  box.className = "print-preview";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", `Print preview: ${title}`);
  const count = pages.length === 1 ? "1 page" : `${pages.length} pages`;
  box.innerHTML = `<div class="print-preview-bar">
      <div class="print-preview-title"><b></b><span>${count}</span></div>
      <button type="button" data-pp="print">${rfIcon("download")}Print</button>
      <button type="button" class="secondary icon-btn" data-pp="close" aria-label="Close">${rfIcon("close")}</button>
    </div>
    <div class="print-preview-scroll"><div class="print-sheet"></div></div>`;
  box.querySelector("b")!.textContent = title;
  const sheet = box.querySelector<HTMLElement>(".print-sheet")!;
  for (const p of pages) p.classList.add("print-page");
  sheet.append(...pages);

  // Scale the pages to the screen; never larger than paper.
  const scroll = box.querySelector<HTMLElement>(".print-preview-scroll")!;
  const fit = () => {
    const room = scroll.clientWidth - 24;
    sheet.style.zoom = String(Math.min(1, Math.max(0.2, room / PAGE_W)));
  };
  const opener = document.activeElement as HTMLElement | null;
  const close = () => {
    box.remove();
    document.documentElement.classList.remove("print-preview-open");
    window.removeEventListener("resize", fit);
    document.removeEventListener("keydown", onKey);
    opener?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
  };
  box.querySelector('[data-pp="close"]')!.addEventListener("click", close);
  box.querySelector('[data-pp="print"]')!.addEventListener("click", () => window.print());
  window.addEventListener("resize", fit);
  document.addEventListener("keydown", onKey);

  document.documentElement.classList.add("print-preview-open");
  document.body.append(box);
  fit();
  box.querySelector<HTMLElement>('[data-pp="print"]')!.focus();
}
