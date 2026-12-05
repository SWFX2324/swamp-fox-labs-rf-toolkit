import { describe, expect, it } from "vitest";
import { ServerError, TimeoutError, fetchWithRetry, isNetworkError, loadErrorText, shortReason } from "./errors";
import { asideKey, setAside } from "./setAside";
import { emptyImportText } from "./tak";

const ok = () => new Response("x", { status: 200 });
/** A fetch that answers from a list, one per call. */
const scripted = (answers: (Response | Error | "hang")[]) => {
  let calls = 0;
  const fetcher = ((_url: string, init?: RequestInit) => {
    const a = answers[Math.min(calls++, answers.length - 1)];
    if (a === "hang")
      return new Promise((_, no) => init?.signal?.addEventListener("abort", () => no(new DOMException("Aborted", "AbortError"))));
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  }) as typeof fetch;
  return { fetcher, calls: () => calls };
};
const fast = { retryDelayMs: 1, timeoutMs: 30 };

describe("fetchWithRetry", () => {
  it("returns a good answer", async () => {
    const f = scripted([ok()]);
    expect((await fetchWithRetry("u", undefined, { ...fast, fetcher: f.fetcher })).status).toBe(200);
    expect(f.calls()).toBe(1);
  });

  it("retries once after no answer, then succeeds", async () => {
    const f = scripted([new TypeError("Load failed"), ok()]);
    expect((await fetchWithRetry("u", undefined, { ...fast, fetcher: f.fetcher })).status).toBe(200);
    expect(f.calls()).toBe(2);
  });

  it("retries a server error but not a missing file", async () => {
    const busy = scripted([new Response("", { status: 503 }), ok()]);
    expect((await fetchWithRetry("u", undefined, { ...fast, fetcher: busy.fetcher })).status).toBe(200);
    const missing = scripted([new Response("", { status: 404 }), ok()]);
    await expect(fetchWithRetry("u", undefined, { ...fast, fetcher: missing.fetcher })).rejects.toBeInstanceOf(ServerError);
    expect(missing.calls()).toBe(1);
  });

  it("gives up with a TimeoutError when every try hangs", async () => {
    const f = scripted(["hang"]);
    await expect(fetchWithRetry("u", undefined, { ...fast, fetcher: f.fetcher })).rejects.toBeInstanceOf(TimeoutError);
    expect(f.calls()).toBe(2);
  });

  it("stops without retrying when the caller aborts", async () => {
    const f = scripted(["hang"]);
    const c = new AbortController();
    const p = fetchWithRetry("u", c.signal, { ...fast, timeoutMs: 5000, fetcher: f.fetcher });
    c.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
    expect(f.calls()).toBe(1);
  });
});

describe("error words", () => {
  it("knows each browser's no-answer error", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isNetworkError(new TypeError("NetworkError when attempting to fetch resource."))).toBe(true);
    expect(isNetworkError(new TypeError("x is undefined"))).toBe(false);
  });

  it("says plainly what failed", () => {
    expect(loadErrorText(new TypeError("Load failed"), "this area's terrain", true)).toBe("No connection, and this area's terrain isn't saved yet.");
    expect(loadErrorText(new Error("x"), "this area's terrain", false)).toBe("No connection, and this area's terrain isn't saved yet.");
    expect(loadErrorText(new TimeoutError(), "t", true)).toMatch(/too slow/);
    expect(loadErrorText(new ServerError(503), "t", true)).toMatch(/error 503/);
    expect(loadErrorText(new Error("bad grid"), "t", true)).toMatch(/bad grid/);
    expect(shortReason(new ServerError(502), true)).toBe("server error 502");
  });
});

describe("setAside", () => {
  const store = (init: Record<string, string>) => {
    const m = new Map(Object.entries(init));
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };

  it("keeps the first unreadable copy", () => {
    const s = store({ "rf-toolkit:plan": "{broken" });
    expect(setAside(s, "rf-toolkit:plan")).toBe(true);
    s.setItem("rf-toolkit:plan", "{also broken");
    expect(setAside(s, "rf-toolkit:plan")).toBe(false);
    expect(s.m.get(asideKey("rf-toolkit:plan"))).toBe("{broken");
  });

  it("does nothing when there's nothing saved", () => {
    expect(setAside(store({}), "rf-toolkit:plan")).toBe(false);
  });
});

describe("emptyImportText", () => {
  const text = (s: string) => new TextEncoder().encode(s);

  it("says when a file isn't a map file", async () => {
    expect(await emptyImportText("notes.txt", text("hello"), "points")).toMatch(/^That isn't a map file/);
  });

  it("says when a zip is damaged", async () => {
    expect(await emptyImportText("a.kmz", new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), "points")).toBe("That zip file is damaged or empty.");
  });

  it("points GPX files to routes when importing sites", async () => {
    expect(await emptyImportText("a.gpx", text("<gpx></gpx>"), "points")).toMatch(/Comms on the Move/);
  });

  it("says what a map file lacks", async () => {
    expect(await emptyImportText("a.kml", text("<kml></kml>"), "points")).toMatch(/No named points/);
    expect(await emptyImportText("a.gpx", text("<gpx></gpx>"), "route")).toMatch(/No route line/);
  });
});
