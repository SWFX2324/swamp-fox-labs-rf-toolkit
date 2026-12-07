// The launch splash (markup and styles in index.html). It stays up at least
// briefly so it doesn't flash, then fades out once the first page is ready.
// A tap skips it. Its own CSS hides it after 3 s whatever happens here.

/** Shortest time the splash shows, from the start of the page load, ms. */
const MIN_SHOW_MS = 700;
/** How long the fade takes, ms (matches index.html), plus a little slack. */
const FADE_MS = 300;

let done = false;

/** Fades the splash out and removes it. Safe to call more than once. */
export function hideSplash(now = performance.now()): void {
  const splash = document.getElementById("splash");
  if (done || !splash) return;
  done = true;
  setTimeout(() => {
    splash.classList.add("splash-out");
    setTimeout(() => splash.remove(), FADE_MS);
  }, Math.max(0, MIN_SHOW_MS - now));
}

/** Lets a tap on the splash skip straight to the app. */
export function startSplash(): void {
  document.getElementById("splash")?.addEventListener("pointerdown", () => hideSplash(MIN_SHOW_MS), { once: true });
}
