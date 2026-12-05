// "Check for updates": asks the service worker to look for a new version now
// instead of waiting for its own schedule. A new version still waits for the
// user's tap: when one downloads, the usual Update button appears in the top
// bar (main.ts), and this only says so.

import { rfIcon } from "../ui/rfIcons";

let registration: ServiceWorkerRegistration | undefined;

/** Keeps the service worker registration main.ts gets when the app starts. */
export const setRegistration = (r: ServiceWorkerRegistration | undefined) => {
  registration = r;
};

export type UpdateCheck = "found" | "current" | "offline" | "unavailable";

/** Looks for a new version; resolves once any download has finished. */
export async function checkForUpdates(): Promise<UpdateCheck> {
  if (document.querySelector(".update-btn")) return "found";
  if (!navigator.onLine) return "offline";
  const reg = registration ?? (await navigator.serviceWorker?.getRegistration().catch(() => undefined));
  if (!reg) return "unavailable";
  try {
    await reg.update();
  } catch {
    return navigator.onLine ? "unavailable" : "offline";
  }
  // A new version downloads after the check; wait for it to finish installing.
  const sw = reg.installing;
  if (sw) {
    await new Promise<void>((done) => {
      const timer = setTimeout(done, 30_000);
      sw.addEventListener("statechange", () => {
        if (sw.state === "installed" || sw.state === "redundant") {
          clearTimeout(timer);
          done();
        }
      });
    });
  }
  return reg.waiting || document.querySelector(".update-btn") ? "found" : "current";
}

/** The button and its status line. */
export const updateCheckHtml = () =>
  `<div class="update-check"><button type="button" class="secondary" data-action="checkUpdates">${rfIcon("refresh")}Check for updates</button><span class="note" data-out="updateStatus" role="status"></span></div>`;

/** Wires the button inside root; version is the one this page runs. */
export function wireUpdateCheck(root: HTMLElement, version: string): void {
  const button = root.querySelector<HTMLButtonElement>('[data-action="checkUpdates"]');
  const status = root.querySelector<HTMLElement>('[data-out="updateStatus"]');
  if (!button || !status) return;
  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "Checking…";
    const result = await checkForUpdates();
    button.disabled = false;
    status.textContent = {
      found: "An update is ready. Tap Update at the top to see what's new and install it.",
      current: `You're on the latest version${version ? ` (${version})` : ""}.`,
      offline: "No connection, so updates can't be checked right now.",
      unavailable: "Updates can't be checked in this browser.",
    }[result];
  });
}
