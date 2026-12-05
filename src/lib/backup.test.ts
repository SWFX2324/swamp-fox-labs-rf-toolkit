import { describe, expect, it } from "vitest";
import { LAST_BACKUP_KEY, daysAgo, makeBackup, readBackup, restoreBackup } from "./backup";
import { clockOffsetMs, describeOffset } from "./clock";

const store = (init: Record<string, string>) => {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    m,
  };
};

describe("Backup", () => {
  it("keeps only the app's keys and round-trips", () => {
    const s = store({ "rf-toolkit:plan": "{\"a\":1}", "rf-toolkit:theme": "dark", other: "x", [LAST_BACKUP_KEY]: "2026-01-01" });
    const b = makeBackup(s, "2026.12.5.2", new Date("2026-12-05T12:00:00Z"));
    expect(Object.keys(b.data).sort()).toEqual(["rf-toolkit:plan", "rf-toolkit:theme"]);
    const read = readBackup(JSON.stringify(b));
    expect(typeof read).not.toBe("string");
    const t = store({ "rf-toolkit:mesh": "old", "rf-toolkit:theme": "light", other: "y" });
    restoreBackup(t, read as Exclude<typeof read, string>);
    expect(Object.fromEntries(t.m)).toEqual({ "rf-toolkit:plan": "{\"a\":1}", "rf-toolkit:theme": "dark", other: "y" });
  });
  it("refuses other files", () => {
    expect(readBackup("nope")).toMatch(/isn't/);
    expect(readBackup(JSON.stringify({ app: "x", data: {} }))).toMatch(/isn't/);
  });
  it("says how long ago", () => {
    const now = new Date(2026, 11, 5, 9);
    expect(daysAgo(new Date(2026, 11, 5, 1).toISOString(), now)).toBe("today");
    expect(daysAgo(new Date(2026, 11, 4, 23).toISOString(), now)).toBe("yesterday");
    expect(daysAgo(new Date(2026, 10, 23).toISOString(), now)).toBe("12 days ago");
  });
});

describe("Clock check", () => {
  it("finds the offset from the Date header", () => {
    const server = Date.parse("Sat, 05 Dec 2026 18:00:00 GMT");
    // Device reads 7.5 s ahead of the server's mid-second, 200 ms trip.
    expect(clockOffsetMs("Sat, 05 Dec 2026 18:00:00 GMT", server + 7900, server + 8100)).toBe(7500);
    expect(clockOffsetMs("garbage", 0, 0)).toBeUndefined();
    expect(describeOffset(7400)).toBe("7 s fast");
    expect(describeOffset(-125_000)).toBe("2 min 5 s slow");
  });
});
