// When saved work can't be read, the page starts fresh, and its next save
// would write over the unreadable copy for good. This keeps that copy under a
// second key first, so it survives (and goes into App Health backups, which
// take every app key) for someone to recover by hand.

/** Storage with the parts this needs. */
export interface AsideStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** The event the page hears when something was set aside; detail is the key. */
export const SET_ASIDE_EVENT = "rf-toolkit:set-aside";

/** Where an unreadable value of key is kept. */
export const asideKey = (key: string) => `${key}:unreadable`;

/**
 * Copies key's value to its set-aside key, unless one is already kept there
 * (the first unreadable copy is the one worth keeping). True when it copied.
 */
export function setAside(storage: AsideStorage, key: string): boolean {
  try {
    const raw = storage.getItem(key);
    if (raw === null || raw === "" || storage.getItem(asideKey(key)) !== null) return false;
    storage.setItem(asideKey(key), raw);
  } catch {
    return false;
  }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SET_ASIDE_EVENT, { detail: key }));
  return true;
}
