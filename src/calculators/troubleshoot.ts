// The "Can't talk" troubleshooter: pick what you're seeing, then work down
// the checks, most likely first. Tapping a check marks it done.

import type { Calculator } from ".";
import { banner } from "./banner";
import { SYMPTOMS, checksFor } from "../lib/troubleshoot";
import { escapeHtml } from "../lib/html";
import { rfIcon } from "../ui/rfIcons";

export const troubleshootCalculator: Calculator = {
  id: "troubleshoot",
  title: "Can't Talk Troubleshooter",
  shortTitle: "Can't talk",
  // Builds the symptom buttons; picking one lists its checks.
  render() {
    const page = document.createElement("div");
    page.className = "ts-page";
    page.innerHTML = `
      ${banner("Can't talk?", "Pick what you're seeing, then work down the checks. Most likely first.")}
      <section class="card">
        <h2 class="ts-head">What's happening?</h2>
        <div class="ts-symptoms">${SYMPTOMS.map((s) => `<button type="button" class="ts-symptom" data-symptom="${s.id}" aria-pressed="false">${escapeHtml(s.label)}</button>`).join("")}</div>
      </section>
      <section class="card" data-out="checksCard" hidden>
        <div class="ts-checks-head">
          <h2 class="ts-head" data-out="checksTitle"></h2>
          <span class="ts-progress" data-out="progress"></span>
        </div>
        <ol class="ts-checks" data-out="checks"></ol>
        <button type="button" class="secondary" data-action="reset">${rfIcon("refresh")}Start over</button>
      </section>`;
    const out = (name: string) => page.querySelector<HTMLElement>(`[data-out="${name}"]`)!;
    let current = "";

    // How many checks are done, out of how many.
    const progress = () => {
      const all = out("checks").querySelectorAll(".ts-check");
      const done = out("checks").querySelectorAll(".ts-check.done");
      out("progress").textContent = `${done.length} of ${all.length} checked`;
    };

    // Lists the checks for a symptom, or hides the list when none is picked.
    const pick = (id: string) => {
      current = id;
      for (const b of page.querySelectorAll<HTMLButtonElement>(".ts-symptom")) b.setAttribute("aria-pressed", String(b.dataset.symptom === id));
      const symptom = SYMPTOMS.find((s) => s.id === id);
      out("checksCard").hidden = !symptom;
      if (!symptom) return;
      out("checksTitle").textContent = symptom.label;
      out("checks").innerHTML = checksFor(id)
        .map(
          (c, i) => `
          <li class="ts-check" data-check="${c.id}">
            <button type="button" class="ts-done" aria-pressed="false" aria-label="Mark checked: ${escapeHtml(c.title)}"><span class="ts-num">${i + 1}</span>${rfIcon("check")}</button>
            <div class="ts-body">
              <b>${escapeHtml(c.title)}</b>
              <p>${escapeHtml(c.how)}</p>
              ${c.tool ? `<a class="ts-tool" href="#${c.tool.hash}">Open ${escapeHtml(c.tool.label)}${rfIcon("chevronRight")}</a>` : ""}
            </div>
          </li>`,
        )
        .join("");
      progress();
    };

    page.querySelector(".ts-symptoms")!.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".ts-symptom");
      if (!b) return;
      pick(b.dataset.symptom === current ? "" : b.dataset.symptom!);
      if (current) out("checksCard").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    out("checks").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".ts-done");
      if (!b) return;
      const on = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(on));
      b.closest(".ts-check")!.classList.toggle("done", on);
      progress();
    });
    page.querySelector('[data-action="reset"]')!.addEventListener("click", () => {
      pick("");
      page.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return page;
  },
};
