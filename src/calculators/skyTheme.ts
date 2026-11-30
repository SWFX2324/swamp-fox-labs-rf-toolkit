// Puts the chosen sky on the page (data-sky on the root element) so every
// picture's colors follow it, and on Auto checks the clock each minute.

import { type SkyChoice, asSkyChoice, resolveSky } from "../lib/sky";

const SKY_KEY = "rf-toolkit:sky";

/** The sky chosen in Settings, or Auto when nothing usable is stored. */
export function getSkyChoice(): SkyChoice {
  try {
    return asSkyChoice(localStorage.getItem(SKY_KEY));
  } catch {
    return "auto";
  }
}

/** Remembers the sky chosen in Settings and shows it at once. */
export function setSkyChoice(choice: SkyChoice): void {
  try {
    localStorage.setItem(SKY_KEY, choice);
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
  current = choice;
  applySky();
}

let current: SkyChoice | undefined;

/** Sets the page's sky from the choice (or the clock, on Auto). */
function applySky(): void {
  current ??= getSkyChoice();
  const sky = resolveSky(current, new Date());
  if (document.documentElement.dataset.sky !== sky) document.documentElement.dataset.sky = sky;
}

/** Shows the sky now and keeps it in step with the clock. */
export function startSky(): void {
  applySky();
  setInterval(applySky, 60_000);
  // A phone waking from sleep may have skipped a few checks.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") applySky();
  });
}
