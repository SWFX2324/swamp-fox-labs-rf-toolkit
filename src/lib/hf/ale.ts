// ALE frequency planning: which frequencies to request so that, at every hour,
// the radio's scan list holds at least one that works. ALE links on the best
// channel it can sound, so a list is as good, hour by hour, as its best channel.

/** An hour's worth: excellent hours count most, then good, then marginal, then reliability itself. */
const hourScore = (best: number) => (best >= 90 ? 1_000_000 : best >= 75 ? 10_000 : best >= 50 ? 100 : 0) + (Number.isFinite(best) ? best : 0);

/** The score of a set of frequencies: rel[hour][freq] is each frequency's reliability, %. */
export function setScore(rel: number[][], set: number[]): number {
  return rel.reduce((sum, row) => sum + hourScore(Math.max(0, ...set.map((k) => row[k] ?? 0))), 0);
}

/**
 * Picks up to n more frequencies (indexes into each rel row, from candidates) to add to start,
 * one at a time, each the one that improves the set most. Stops early when none lifts any
 * hour up a rating (no link, marginal, good, excellent): a channel that only nudges the numbers
 * isn't worth requesting.
 */
export function pickAleSet(rel: number[][], n: number, start: number[] = [], candidates?: number[]): number[] {
  const set = [...start];
  const pool = candidates ?? [...Array(rel[0]?.length ?? 0).keys()];
  for (let added = 0; added < n; added++) {
    const base = setScore(rel, set);
    let bestK = -1;
    let bestGain = 99;
    for (const k of pool) {
      if (set.includes(k)) continue;
      const gain = setScore(rel, [...set, k]) - base;
      if (gain > bestGain) {
        bestGain = gain;
        bestK = k;
      }
    }
    if (bestK < 0) break;
    set.push(bestK);
  }
  return set.slice(start.length);
}

/**
 * Fills out a set with backups, up to n more: each one the frequency that best covers the
 * hours a second time, so ALE still has a working channel when the best one is busy or jammed.
 */
export function pickBackups(rel: number[][], n: number, set: number[], candidates?: number[]): number[] {
  const all = [...set];
  const pool = candidates ?? [...Array(rel[0]?.length ?? 0).keys()];
  const second = (s: number[]) =>
    rel.reduce((sum, row) => {
      const v = s.map((k) => row[k] ?? 0).sort((a, b) => b - a);
      return sum + hourScore(v[1] ?? 0);
    }, 0);
  for (let added = 0; added < n; added++) {
    const base = second(all);
    let bestK = -1;
    let bestGain = 0.5;
    for (const k of pool) {
      if (all.includes(k)) continue;
      const gain = second([...all, k]) - base;
      if (gain > bestGain) {
        bestGain = gain;
        bestK = k;
      }
    }
    if (bestK < 0) break;
    all.push(bestK);
  }
  return all.slice(set.length);
}
