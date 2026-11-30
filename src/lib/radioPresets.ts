// Radio presets the user makes: the numbers for a radio and waveform they
// know, from their own datasheets. The app ships none, so it stays neutral
// about whose radio does what; getting the numbers right is the user's part.
//
// A preset can carry a rate ladder (the data rates a radio steps between, each
// with the signal it needs), a hop limit, and whether relays share one channel.
// From those, each link gets the fastest rate it holds, and each pair of nodes
// the best end-to-end throughput the mesh can carry between them.
//
// Steps can be named for their modulation and coding (16-QAM 3/4), and a mesh
// preset can say which channel width its ladder was entered at. Planning at
// another width scales the ladder the way OFDM radios behave: twice the width
// carries twice the rate and needs 3 dB more signal, since it lets in twice
// the noise.

export const RATE_UNITS = ["kbps", "Mbps"] as const;
export type RateUnit = (typeof RATE_UNITS)[number];

export interface RateStep {
  /** Data rate, in the preset's rate unit, as typed. */
  rate: string;
  /** The weakest signal that rate decodes at, dBm, as typed. */
  sens: string;
  /** What the step is called, such as its modulation and coding (16-QAM 3/4). */
  name?: string;
}

export interface RadioPreset {
  id: string;
  name: string;
  /** Optional: filled into the frequency field when picked. */
  freq?: string;
  freqUnit?: string;
  power?: string;
  powerUnit?: string;
  gain?: string;
  cable?: string;
  /** The weakest usable signal, dBm, for a radio with no rate ladder. A ladder wins over it. */
  sens?: string;
  rateUnit: RateUnit;
  rates: RateStep[];
  /** The channel width the ladder's rates and sensitivities are for, MHz, as typed. */
  bandwidth?: string;
  /** Share of the over-the-air rate left for user data after protocol overhead, percent, as typed. */
  efficiency?: string;
  /** Fixed delay each hop adds (queuing, scheduling, processing), ms, as typed. */
  hopDelay?: string;
  /** Most hops a message may take; blank for no limit. */
  hopLimit?: string;
  /** True when every hop takes turns on one channel, so each hop costs airtime. */
  sharedChannel: boolean;
}

/** The most presets kept per tool; loading drops any beyond it, so saving and importing stop here. */
export const MAX_PRESETS = 40;
const MAX_RATES = 16;
const MAX_TEXT = 40;
const MAX_STEP_NAME = 24;
const MAX_NUMBER_TEXT = 12;

/** The value as text cut to max characters, or undefined when it isn't text at all. */
const str = (v: unknown, max = MAX_NUMBER_TEXT) => (typeof v === "string" ? v.slice(0, max) : undefined);
/**
 * A number field as typed (kept as text so it shows back exactly as entered),
 * or undefined when it isn't a number. A blank field is allowed and stays blank.
 */
const numText = (v: unknown) => {
  const s = str(v);
  return s !== undefined && (s === "" || Number.isFinite(Number(s))) ? s : undefined;
};

/** A preset from untrusted data (storage, a file, a shared link), or undefined if it isn't one. */
export function cleanPreset(raw: unknown): RadioPreset | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, MAX_TEXT)?.trim();
  if (!name) return undefined;
  const rates = (Array.isArray(r.rates) ? r.rates : [])
    .slice(0, MAX_RATES)
    .flatMap((s): RateStep[] => {
      const rate = numText((s as Record<string, unknown>)?.rate);
      const sens = numText((s as Record<string, unknown>)?.sens);
      const name = str((s as Record<string, unknown>)?.name, MAX_STEP_NAME)?.trim();
      if (rate === undefined || sens === undefined || rate === "" || sens === "") return [];
      return [name ? { rate, sens, name } : { rate, sens }];
    });
  const out: RadioPreset = {
    id: typeof r.id === "string" && /^[a-z0-9-]{1,40}$/.test(r.id) ? r.id : newPresetId(),
    name,
    rateUnit: RATE_UNITS.find((u) => u === r.rateUnit) ?? "kbps",
    rates,
    sharedChannel: r.sharedChannel !== false,
  };
  for (const k of ["freq", "power", "gain", "cable", "sens", "hopLimit", "bandwidth", "efficiency", "hopDelay"] as const) {
    const v = numText(r[k]);
    if (v) out[k] = v;
  }
  for (const k of ["freqUnit", "powerUnit"] as const) {
    const v = str(r[k], 4);
    if (v && /^[a-zA-Z]+$/.test(v)) out[k] = v;
  }
  return out;
}

/** A new preset id from the time and a random part, unique enough for one device's list. */
export function newPresetId(): string {
  return `p-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Presets from stored or imported JSON: the valid ones, ids made unique. */
export function cleanPresets(raw: unknown): RadioPreset[] {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  return list.slice(0, MAX_PRESETS).flatMap((p) => {
    const c = cleanPreset(p);
    if (!c) return [];
    if (seen.has(c.id)) c.id = newPresetId();
    seen.add(c.id);
    return [c];
  });
}

/** Two presets that say the same thing, ignoring their ids. */
export function samePreset(a: RadioPreset, b: RadioPreset): boolean {
  // The preset as JSON without its id, so two copies of the same radio compare equal.
  const strip = ({ id: _id, ...rest }: RadioPreset) => JSON.stringify(rest);
  return strip(a) === strip(b);
}

/** A ladder step ready for the math: rate in kbps, the sensitivity it needs, dBm, and its name if it has one. */
export interface Rung {
  kbps: number;
  sensDbm: number;
  name?: string;
}

/**
 * The preset's ladder as numbers, fastest first. `derate` turns a typed
 * sensitivity into the one to plan with (Settings' derating). `widthMHz`, when
 * given and the preset says which width its ladder is for, scales the ladder
 * to that width: rates in proportion, sensitivities by 10·log10 of the ratio.
 */
export function ladder(p: RadioPreset | undefined, derate: (dbm: number) => number = (x) => x, widthMHz?: number): Rung[] {
  if (!p) return [];
  const unit = p.rateUnit === "Mbps" ? 1000 : 1;
  const ref = Number(p.bandwidth);
  const ratio = ref > 0 && widthMHz !== undefined && widthMHz > 0 ? widthMHz / ref : 1;
  const sensShift = 10 * Math.log10(ratio);
  return p.rates
    .map((s): Rung => {
      const r: Rung = { kbps: Number(s.rate) * unit * ratio, sensDbm: derate(Number(s.sens)) + sensShift };
      if (s.name) r.name = s.name;
      return r;
    })
    .filter((r) => r.kbps > 0 && Number.isFinite(r.sensDbm))
    .sort((a, b) => b.kbps - a.kbps || a.sensDbm - b.sensDbm);
}

/** A step for people: its name and rate, or just the rate. */
export function rungWords(r: Rung): string {
  return r.name ? `${r.name}, ${formatRate(r.kbps)}` : formatRate(r.kbps);
}

/** A figure in dB to one decimal place. */
const dbText = (v: number) => `${v.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dB`;
/** A shortfall in dB, where one that rounds to nothing still reads as a little. */
const needText = (v: number) => (v < 0.05 ? "under 0.1 dB" : dbText(v));

/**
 * What a link's rate looks like, in a few short lines: the step it holds with
 * the fade margin kept (at the planning reliability), the dB it has to spare
 * and what the next step up needs, and, when typical conditions would hold a
 * different step, that one too. Empty when no step decodes at all.
 */
export function linkRateLines(
  rslDbm: number,
  rungs: Rung[],
  fadeMarginDb: number,
  /** The received level in typical (median) conditions, when worked out. */
  typicalRslDbm?: number,
  /** The planning reliability, percent, to say what "holds" means. */
  reliability?: number,
): string[] {
  const { solid, any } = rateAt(rslDbm, rungs, fadeMarginDb);
  if (!any) return [];
  const lines: string[] = [];
  const when = reliability && reliability !== 50 ? ` ${reliability}% of the time` : "";
  if (solid) {
    lines.push(`Holds ${rungWords(solid)}${when}`);
    const spare = rslDbm - solid.sensDbm - fadeMarginDb;
    const up = rungs[rungs.indexOf(solid) - 1];
    lines.push(`${dbText(spare)} to spare${up ? `; ${up.name ?? formatRate(up.kbps)} needs ${needText(up.sensDbm + fadeMarginDb - rslDbm)} more` : ""}`);
  } else {
    lines.push(`${rungWords(any)} only under the fade margin`);
    const slowest = rungs[rungs.length - 1];
    lines.push(`${slowest.name ?? formatRate(slowest.kbps)} needs ${needText(slowest.sensDbm + fadeMarginDb - rslDbm)} more to hold`);
  }
  if (typicalRslDbm !== undefined) {
    const typical = rateAt(typicalRslDbm, rungs, fadeMarginDb).solid;
    if (typical && typical !== solid) lines.push(`Typically ${rungWords(typical)}`);
  }
  return lines;
}

/** Protocol efficiency when a preset doesn't set one, percent: a typical share of the air rate left for user data. */
export const DEFAULT_EFFICIENCY = 65;
/** Delay per hop when a preset doesn't set one, ms. */
export const DEFAULT_HOP_DELAY_MS = 5;

/** The preset's protocol efficiency as a fraction (5% to 100%), or the default. */
export function efficiencyOf(p: RadioPreset | undefined): number {
  const v = Number(p?.efficiency);
  return (v >= 5 && v <= 100 ? v : DEFAULT_EFFICIENCY) / 100;
}

/** The preset's delay per hop, ms (0 to 1000), or the default. */
export function hopDelayOf(p: RadioPreset | undefined): number {
  const raw = p?.hopDelay;
  const v = Number(raw);
  return raw !== undefined && raw !== "" && v >= 0 && v <= 1000 ? v : DEFAULT_HOP_DELAY_MS;
}

/** The hop limit as a number, or undefined for none. */
export function hopLimit(p: RadioPreset | undefined): number | undefined {
  const n = Math.floor(Number(p?.hopLimit));
  return n >= 1 ? n : undefined;
}

export interface LinkRate {
  /** Fastest rate that keeps the fade margin, if any. */
  solid?: Rung;
  /** Fastest rate that decodes at all (may be under the fade margin), if any. */
  any?: Rung;
}

/** The rates a link holds at this received level, in its weaker direction. */
export function rateAt(rslDbm: number, rungs: Rung[], fadeMarginDb: number): LinkRate {
  return {
    solid: rungs.find((r) => rslDbm - r.sensDbm >= fadeMarginDb),
    any: rungs.find((r) => rslDbm - r.sensDbm >= 0),
  };
}

export interface Route {
  /** End-to-end throughput, kbps. */
  kbps: number;
  hops: number;
}

/**
 * The best route between every pair of nodes, using only the given links (each
 * with the rate it holds) and at most `maxHops` hops.
 *
 * On a shared channel every hop takes turns on the air, so a message's time on
 * the air adds up hop by hop: throughput is 1 divided by the sum of 1/rate over
 * the hops. Otherwise relays forward at once and the slowest hop sets the pace:
 * throughput is the lowest hop rate.
 * Both ignore protocol overhead and other traffic, so real throughput is lower.
 */
export function bestRoutes(
  n: number,
  links: { a: number; b: number; kbps: number }[],
  maxHops: number = n - 1,
  sharedChannel = true,
): (Route | undefined)[][] {
  const hopsAllowed = Math.max(1, Math.min(maxHops, Math.max(1, n - 1)));
  // Bellman-Ford search, one round per hop allowed: after round k, each node's
  // best route from the start node using at most k hops is known.
  // Shared channel: the score is the total airtime per kbit, the sum of 1/rate, kept as low as possible.
  // Separate channels: the score is the slowest hop's rate, kept as high as possible.
  type Cell = { score: number; hops: number } | undefined;
  // True when score x beats score y: lower airtime on a shared channel, a faster slowest hop otherwise.
  const better = (x: number, y: number) => (sharedChannel ? x < y : x > y);
  // A route's score after one more hop at the given rate.
  const combine = (path: number, edge: number) => (sharedChannel ? path + 1 / edge : Math.min(path, edge));
  const start = sharedChannel ? 0 : Number.POSITIVE_INFINITY;
  const result: (Route | undefined)[][] = [];
  for (let s = 0; s < n; s++) {
    let cur: Cell[] = Array.from({ length: n }, (_, i) => (i === s ? { score: start, hops: 0 } : undefined));
    const best: Cell[] = [...cur];
    for (let k = 0; k < hopsAllowed; k++) {
      const next: Cell[] = [...cur];
      for (const { a, b, kbps } of links) {
        if (!(kbps > 0)) continue;
        for (const [u, v] of [
          [a, b],
          [b, a],
        ]) {
          const from = cur[u];
          if (!from) continue;
          const score = combine(from.score, kbps);
          const there = next[v];
          if (!there || better(score, there.score) || (score === there.score && from.hops + 1 < there.hops)) {
            next[v] = { score, hops: from.hops + 1 };
          }
        }
      }
      cur = next;
      for (let i = 0; i < n; i++) {
        const c = cur[i];
        const b = best[i];
        if (c && (!b || better(c.score, b.score) || (c.score === b.score && c.hops < b.hops))) best[i] = c;
      }
    }
    result.push(
      best.map((c, t) => {
        if (!c || t === s) return undefined;
        const kbps = sharedChannel ? 1 / c.score : c.score;
        return Number.isFinite(kbps) && kbps > 0 ? { kbps, hops: c.hops } : undefined;
      }),
    );
  }
  return result;
}

/** A rate for people: kbps under 1000, Mbps above, to three significant figures. */
export function formatRate(kbps: number): string {
  const [v, unit] = kbps >= 1000 ? [kbps / 1000, "Mbps"] : [kbps, "kbps"];
  const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return `${Number(v.toFixed(digits)).toLocaleString()} ${unit}`;
}
