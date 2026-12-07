// Shorter share links for QR codes. A share link carries the plan as base64 of
// its JSON ("#mesh?plan=…"); a QR link carries it deflated first
// ("#mesh?pz=…"), about a third the size, so a whole mesh fits one code. The
// app expands a "pz" link back into a normal "plan" link on arrival, so the
// plan is validated the same way either way (lib/plans.ts).

const toB64Url = (bytes: Uint8Array) => {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64Url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Bytes run through a compression or decompression stream. */
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/**
 * Inflates bytes, stopping as soon as the output passes the limit, so a small
 * crafted link can't expand to fill memory. Undefined when it's too big.
 */
async function inflateUpTo(bytes: Uint8Array, limit: number): Promise<Uint8Array | undefined> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** True when this browser can compress (Safari 16.4 and later, Chrome, Firefox). */
export const canCompress = () => typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";

/** The largest expanded plan accepted, bytes: matches each share link's limit after base64. A whole plan (#plan) is bigger. */
const maxExpanded = (tool: string) => (tool === "plan" ? 300_000 : 6000);

/**
 * A share link with its plan deflated: "#tool?plan=…" becomes "#tool?pz=…".
 * Returns the link unchanged when it has no plan or the browser can't compress.
 */
export async function compactShareUrl(url: string): Promise<string> {
  const m = /^(.*#[a-z]+)\?plan=([A-Za-z0-9_-]+)$/.exec(url);
  if (!m || !canCompress()) return url;
  const packed = await pipe(fromB64Url(m[2]), new CompressionStream("deflate-raw"));
  return `${m[1]}?pz=${toB64Url(packed)}`;
}

/**
 * The normal share hash for a deflated one: "#tool?pz=…" becomes
 * "#tool?plan=…". Undefined when it isn't one, or can't be read.
 */
export async function expandShareHash(hash: string): Promise<string | undefined> {
  const m = /^#([a-z]+)\?pz=([A-Za-z0-9_-]{1,30000})$/.exec(hash);
  if (!m || !canCompress()) return undefined;
  try {
    const bytes = await inflateUpTo(fromB64Url(m[2]), maxExpanded(m[1]));
    if (!bytes) return undefined;
    return `#${m[1]}?plan=${toB64Url(bytes)}`;
  } catch {
    return undefined;
  }
}

/**
 * The share hash inside a scanned code, if it's an RF Toolkit plan for one of
 * the given tools: a full link to either site, or just its "#…" part.
 */
export function shareHashFromScan(text: string, toolIds: string[]): string | undefined {
  const at = text.indexOf("#");
  if (at < 0) return undefined;
  const hash = text.slice(at).trim();
  const m = /^#([a-z]+)\?(plan|pz)=[A-Za-z0-9_-]+$/.exec(hash);
  return m && toolIds.includes(m[1]) ? hash : undefined;
}
