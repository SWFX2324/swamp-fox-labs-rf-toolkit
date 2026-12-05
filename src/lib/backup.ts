// Backup and restore: everything the app keeps in localStorage (plans, sites,
// radios, saved patterns, settings) in one file. Map tiles and HF data aren't
// in it; they download again.

const PREFIX = "rf-toolkit:";
/** When the last backup was made; not itself backed up. */
export const LAST_BACKUP_KEY = "rf-toolkit:last-backup";
const APP = "swamp-fox-labs-rf-toolkit";

export interface Backup {
  app: string;
  /** The app version that made it. */
  version: string;
  /** ISO time it was made. */
  savedAt: string;
  data: Record<string, string>;
}

/** Storage with the parts this needs. */
export interface BackupStorage {
  readonly length: number;
  key(i: number): string | null;
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const appKeys = (s: BackupStorage) => {
  const keys: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(PREFIX) && k !== LAST_BACKUP_KEY) keys.push(k);
  }
  return keys;
};

/** A backup of everything the app keeps. */
export function makeBackup(s: BackupStorage, version: string, now = new Date()): Backup {
  const data: Record<string, string> = {};
  for (const k of appKeys(s)) data[k] = s.getItem(k) ?? "";
  return { app: APP, version, savedAt: now.toISOString(), data };
}

/** Reads a backup file, or says why it can't. */
export function readBackup(text: string): Backup | string {
  let b: Partial<Backup>;
  try {
    b = JSON.parse(text) as Partial<Backup>;
  } catch {
    return "That file isn't an RF Toolkit backup.";
  }
  if (b?.app !== APP || typeof b.data !== "object" || !b.data) return "That file isn't an RF Toolkit backup.";
  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(b.data)) if (k.startsWith(PREFIX) && k !== LAST_BACKUP_KEY && typeof v === "string") data[k] = v;
  return { app: APP, version: String(b.version ?? ""), savedAt: String(b.savedAt ?? ""), data };
}

/** Replaces what the app keeps with the backup's. */
export function restoreBackup(s: BackupStorage, b: Backup): void {
  for (const k of appKeys(s)) if (!(k in b.data)) s.removeItem(k);
  for (const [k, v] of Object.entries(b.data)) s.setItem(k, v);
}

/** How many things a backup holds that a user would call theirs: plans and saved items. */
export const backupItems = (b: Backup) => Object.keys(b.data).length;

/** "today", "yesterday" or "12 days ago". */
export function daysAgo(iso: string, now = new Date()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "unknown";
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((day(now) - day(new Date(t))) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}
