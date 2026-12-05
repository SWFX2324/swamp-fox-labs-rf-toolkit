// Tells the user when the browser refuses to save. Every page already keeps
// working when storage says no (full, or blocked in private browsing), but
// quietly: plans and changes would vanish on the next reload without a word.
// This watches every save the app makes and shows one notice the first time
// one fails.

import { showNotice } from "./appNotice";

const PREFIX = "rf-toolkit:";

/** The notice for a refused save. */
export const STORAGE_NOTICE = "This device isn't saving your changes: its storage is full or blocked. Anything new is lost when the page closes.";

/** Wraps localStorage's setItem so a refused app save shows the notice. The error still reaches the page. */
export function watchStorageWrites(): void {
  if (typeof Storage === "undefined") return;
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
    try {
      setItem.call(this, key, value);
    } catch (err) {
      if (this === globalThis.localStorage && String(key).startsWith(PREFIX)) showNotice("storage", STORAGE_NOTICE, { once: true });
      throw err;
    }
  };
}
