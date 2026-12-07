// The launch splash (markup and styles in index.html). It holds for a set time
// after the app's code starts, so it's seen rather than flashed (on a phone the
// system's own launch screen covers the first part of the load), then fades
// once the first page is ready. A tap skips it. Its own CSS hides it after
// 3 s whatever happens here.

/** How long the splash holds after the app's code starts, ms. */
const HOLD_MS = 1200;
/** How long the fade takes, ms (matches index.html), plus a little slack. */
const FADE_MS = 300;

/** When the app's code started; the splash is already on screen by then. */
let startedAt = 0;
let pageReady = false;
let gone = false;

/** Fades the splash out and removes it, once. */
function fadeOut(): void {
  const splash = document.getElementById("splash");
  if (gone || !splash) return;
  gone = true;
  splash.classList.add("splash-out");
  setTimeout(() => splash.remove(), FADE_MS);
}

/** Starts the hold, and lets a tap skip straight to the app. Call first thing at startup. */
export function startSplash(): void {
  startedAt = performance.now();
  const splash = document.getElementById("splash");
  splash?.addEventListener("pointerdown", fadeOut, { once: true });
  setTimeout(() => pageReady && fadeOut(), HOLD_MS);
}

/** The first page is ready: fades the splash now if the hold is over, or when it ends. */
export function hideSplash(): void {
  pageReady = true;
  if (performance.now() - startedAt >= HOLD_MS) fadeOut();
}
