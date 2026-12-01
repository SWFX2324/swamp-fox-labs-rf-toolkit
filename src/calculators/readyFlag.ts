// The top bar's "Not ready" flag: shown when the Ready check finds something
// that would stop the plans working offline, and gone once it's fixed. It
// checks a few seconds after the app opens, after each page change (saving an
// area or moving a pin happens on another page), and when the connection
// drops or returns.

import { checkReadiness } from "./readiness";
import { rfIcon } from "../ui/rfIcons";

/** Starts watching. Call once. */
export function startReadyFlag(): void {
  let timer = 0;
  let running = false;
  // Runs the check and shows or removes the flag.
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const { problems } = await checkReadiness();
      show(problems);
    } finally {
      running = false;
    }
  };
  // Runs the check after a pause, so a burst of changes runs it once.
  const soon = (ms: number) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => void run(), ms);
  };
  soon(3000);
  window.addEventListener("hashchange", () => soon(1500));
  window.addEventListener("online", () => soon(500));
  window.addEventListener("offline", () => soon(500));
}

/** Shows the flag for problems to fix, or removes it when there are none. */
function show(problems: number): void {
  let flag = document.querySelector<HTMLAnchorElement>(".ready-flag");
  if (!problems) {
    flag?.remove();
    return;
  }
  if (!flag) {
    flag = document.createElement("a");
    flag.className = "ready-flag";
    flag.href = "#ready";
    flag.innerHTML = `${rfIcon("shield")}<span class="ready-flag-label">Not ready</span>`;
    document.querySelector(".top-actions")?.prepend(flag);
  }
  const words = `Not ready for offline: ${problems} to fix. Open Ready check.`;
  flag.title = words;
  flag.setAttribute("aria-label", words);
}
