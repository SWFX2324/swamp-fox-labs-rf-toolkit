// The clock check: how far the device clock is from real time, read from a web
// server's Date header. That header is whole seconds, so the answer is good to
// about a second, enough to catch a clock set by hand or off by minutes.

/** The device clock's offset, ms (positive = fast), from a server's Date header and the request's start and end on the device. */
export function clockOffsetMs(dateHeader: string, sentMs: number, receivedMs: number): number | undefined {
  const server = Date.parse(dateHeader);
  if (!Number.isFinite(server)) return undefined;
  // The header is truncated to the second: its middle is half a second later.
  const serverMid = server + 500;
  const deviceMid = (sentMs + receivedMs) / 2;
  return deviceMid - serverMid;
}

/** Off by this much or more counts as wrong, ms: the header's second plus the trip. */
export const CLOCK_TOLERANCE_MS = 2000;

/** "7 s fast", "2 min 5 s slow". */
export function describeOffset(ms: number): string {
  const s = Math.round(Math.abs(ms) / 1000);
  const words = s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
  return `${words} ${ms > 0 ? "fast" : "slow"}`;
}

/** Asks the app's own server for the time; undefined when offline or no answer. */
export async function checkClock(url: string): Promise<number | undefined> {
  try {
    // A query string the offline worker has never cached, so the answer comes from the network.
    const sent = Date.now();
    const res = await fetch(`${url}?clock=${sent}`, { method: "HEAD", cache: "no-store" });
    const received = Date.now();
    const date = res.headers.get("date");
    // A slow answer can't pin the time down.
    if (!date || received - sent > 3000) return undefined;
    return clockOffsetMs(date, sent, received);
  } catch {
    return undefined;
  }
}
