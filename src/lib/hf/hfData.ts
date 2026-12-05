// The HF engine's monthly data (hf/*.hfz) on this device. The service worker
// keeps each file in the "hf-data" cache the first time the planner fetches it;
// App Health uses this to list saved months and to save months ahead of time,
// into the same cache under the same addresses, so the worker finds them offline.

export const HF_CACHE = "hf-data";
/** About how much one month adds, MB. */
export const HF_MONTH_MB = 6.8;
/** Every month needs this one too. */
const SHARED = "P1239-3.hfz";

const url = (name: string) => new URL(`${import.meta.env.BASE_URL}hf/${name}`, self.location.origin).href;
const monthFiles = (month: number) => {
  const mm = String(month).padStart(2, "0");
  return [`ionos${mm}.hfz`, `COEFF${mm}W.hfz`];
};

const openCache = async () => (typeof caches === "undefined" ? undefined : caches.open(HF_CACHE).catch(() => undefined));

/** The months (1 to 12) whose data is all on this device. */
export async function savedHfMonths(): Promise<number[]> {
  const cache = await openCache();
  if (!cache || !(await cache.match(url(SHARED)))) return [];
  const months: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const found = await Promise.all(monthFiles(m).map((f) => cache.match(url(f))));
    if (found.every(Boolean)) months.push(m);
  }
  return months;
}

/** Downloads any of these months not yet saved; onMonth reports each as it starts. */
export async function saveHfMonths(months: number[], onMonth?: (month: number, index: number) => void): Promise<void> {
  const cache = await openCache();
  if (!cache) throw new Error("This browser can't save data for offline use.");
  if (!(await cache.match(url(SHARED)))) await cache.add(url(SHARED));
  for (const [i, m] of months.entries()) {
    onMonth?.(m, i);
    for (const f of monthFiles(m)) if (!(await cache.match(url(f)))) await cache.add(url(f));
  }
}

/** This month and the next ones, count in all, as 1 to 12. */
export const monthsAhead = (count: number, now = new Date()) => Array.from({ length: count }, (_, i) => ((now.getMonth() + i) % 12) + 1);

/** The HF Planner's month, when both of its stations are placed. */
export function hfPlanMonth(read: (key: string) => string | null): number | undefined {
  try {
    const raw = JSON.parse(read("rf-toolkit:hf") ?? "{}") as { a?: unknown; b?: unknown; fields?: { month?: string } };
    if (!raw?.a || !raw?.b) return undefined;
    const m = Number(raw.fields?.month) || new Date().getMonth() + 1;
    return m >= 1 && m <= 12 ? m : undefined;
  } catch {
    return undefined;
  }
}
