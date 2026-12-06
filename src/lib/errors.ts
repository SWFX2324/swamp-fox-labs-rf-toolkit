// Shared error handling: downloads with a time limit and a retry, and plain
// words for what went wrong, so every tool says the same thing for the same
// failure instead of the browser's own text ("Load failed", "Failed to fetch").

/** A server answered, but with an error. */
export class ServerError extends Error {
  constructor(readonly status: number) {
    super(`Server error ${status}`);
    this.name = "ServerError";
  }
}

/** A download took longer than its limit. */
export class TimeoutError extends Error {
  constructor() {
    super("Timed out");
    this.name = "TimeoutError";
  }
}

/** One download's limit, ms: a terrain tile is about 110 KB, so this is a very weak signal. */
export const FETCH_TIMEOUT_MS = 20_000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** True for a request that never got an answer: no signal, a dead server, or Wi-Fi with no internet. */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof TimeoutError) return true;
  if (!(err instanceof Error)) return false;
  // Chrome "Failed to fetch", Safari "Load failed", Firefox "NetworkError when attempting to fetch resource".
  return err.name === "NetworkError" || (err instanceof TypeError && /fetch|load failed|network/i.test(err.message));
}

/** True when the user (or a newer request) stopped it, which needs no message. */
export const isAbort = (err: unknown) => err instanceof Error && err.name === "AbortError";

const retryable = (err: unknown) => isNetworkError(err) || (err instanceof ServerError && (err.status >= 500 || err.status === 429));

/**
 * fetch with a time limit and one retry when the request got no answer or a
 * server error. Throws ServerError for an error answer, TimeoutError when every
 * try ran out of time, and an AbortError when the caller's signal stops it.
 */
export async function fetchWithRetry(
  url: string,
  signal?: AbortSignal,
  {
    timeoutMs = FETCH_TIMEOUT_MS,
    retries = 1,
    retryDelayMs = 1000,
    fetcher = fetch as typeof fetch,
    init,
  }: { timeoutMs?: number; retries?: number; retryDelayMs?: number; fetcher?: typeof fetch; init?: RequestInit } = {},
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const stop = () => controller.abort();
    signal?.addEventListener("abort", stop);
    try {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const res = await fetcher(url, { ...init, signal: controller.signal });
      if (!res.ok) throw new ServerError(res.status);
      return res;
    } catch (err) {
      if (signal?.aborted) throw err instanceof Error && err.name === "AbortError" ? err : new DOMException("Aborted", "AbortError");
      const e = timedOut ? new TimeoutError() : err;
      if (attempt >= retries || !retryable(e)) throw e;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
    await wait(retryDelayMs);
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  }
}

/**
 * A sentence for a failed load of `thing` (for example "this area's terrain"):
 * no connection, too slow, the server's fault, or, for anything else, the error
 * itself, since that's a fault in the app worth reporting.
 */
export function loadErrorText(err: unknown, thing: string, online = typeof navigator === "undefined" || navigator.onLine): string {
  if (err instanceof TimeoutError) return `The connection is too slow to load ${thing}. Try again with a better signal.`;
  if (!online || isNetworkError(err)) return `No connection, and ${thing} isn't saved yet.`;
  if (err instanceof ServerError) return `The map server didn't answer (error ${err.status}), so ${thing} didn't load. Try again shortly.`;
  return `Something went wrong loading ${thing}: ${err instanceof Error ? err.message : String(err)}`;
}

/** A few words on why a load failed, for inside a sentence: "no connection", "connection too slow", "server error 503". */
export function shortReason(err: unknown, online = typeof navigator === "undefined" || navigator.onLine): string {
  if (err instanceof TimeoutError) return "connection too slow";
  if (!online || isNetworkError(err)) return "no connection, and this area isn't saved";
  if (err instanceof ServerError) return `server error ${err.status}`;
  return err instanceof Error ? err.message : String(err);
}
