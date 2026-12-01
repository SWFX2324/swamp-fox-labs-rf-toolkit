// Co-site checks for radios sharing one position: intermodulation products
// (new signals made when transmitters mix in a receiver's front end, an
// amplifier or a rusty joint) and harmonics that land on a receiver, and
// transmitters close in frequency to another radio's receiver.
//
// Products checked:
//   2nd order   A + B, |A − B|
//   3rd order   2A − B, A + B − C
//   5th order   3A − 2B
//   harmonics   2A, 3A
// A product hits a receiver when its spread overlaps the receive channel: a
// product's width is the sum of its parts' widths times their multipliers.
// Whether a hit really interferes depends on power, antenna spacing and
// filtering, which this doesn't model, so hits are things to check, not
// certainties. Odd orders (3rd, 5th) fall close to the transmitters and get
// past channel filters; 2nd order and harmonics usually land far away, where a
// filter can stop them.

export interface SiteRadio {
  name: string;
  /** Transmit frequency, MHz. */
  txMHz: number;
  /** Receive frequency, MHz (the same as transmit for simplex). */
  rxMHz: number;
  /** Channel width, kHz. */
  widthKHz: number;
}

export type HitLevel = "likely" | "possible";

export interface Hit {
  /** The radio whose receiver is hit, by its place in the list. */
  victim: number;
  /** The product as written, such as "2×A − B". */
  formula: string;
  /** The radios making it, by place in the list. */
  sources: number[];
  order: number;
  kind: "intermod" | "harmonic" | "spacing";
  productMHz: number;
  /** How far the product's center is from the receive frequency, kHz. */
  offsetKHz: number;
  level: HitLevel;
}

/** A transmitter's part in a product: which radio, and its multiplier. */
type Term = [radio: number, coef: number];

/** Every product to try, from n transmitters, with its order. */
function products(n: number): { terms: Term[]; order: number; kind: Hit["kind"] }[] {
  const out: { terms: Term[]; order: number; kind: Hit["kind"] }[] = [];
  for (let a = 0; a < n; a++) {
    out.push({ terms: [[a, 2]], order: 2, kind: "harmonic" }, { terms: [[a, 3]], order: 3, kind: "harmonic" });
    for (let b = 0; b < n; b++) {
      if (b === a) continue;
      if (a < b) out.push({ terms: [[a, 1], [b, 1]], order: 2, kind: "intermod" }, { terms: [[a, 1], [b, -1]], order: 2, kind: "intermod" });
      out.push({ terms: [[a, 2], [b, -1]], order: 3, kind: "intermod" }, { terms: [[a, 3], [b, -2]], order: 5, kind: "intermod" });
      for (let c = 0; c < n; c++) {
        if (c === a || c === b || b < a) continue;
        out.push({ terms: [[a, 1], [b, 1], [c, -1]], order: 3, kind: "intermod" });
      }
    }
  }
  return out;
}

/** A product written with radio letters, such as "2×A − B" or "A + B − C". */
function formulaOf(terms: Term[], letter: (i: number) => string): string {
  return terms
    .map(([r, k], i) => {
      const mag = Math.abs(k);
      const body = `${mag > 1 ? `${mag}×` : ""}${letter(r)}`;
      if (i === 0) return k < 0 ? `−${body}` : body;
      return `${k < 0 ? "−" : "+"} ${body}`;
    })
    .join(" ");
}

/** The letter for a radio by its place in the list: A, B, C… */
export const radioLetter = (i: number) => String.fromCharCode(65 + (i % 26));

/** How close a transmitter can be to another radio's receiver before it's flagged: 2% of the frequency. */
export const SPACING_SHARE = 0.02;

/** Every hit at the site, likely ones first, then by receiver. */
export function cositeHits(radios: SiteRadio[]): Hit[] {
  const ok = (r: SiteRadio) => r.txMHz > 0 && r.rxMHz > 0 && r.widthKHz > 0;
  const hits: Hit[] = [];
  for (const { terms, order, kind } of products(radios.length)) {
    if (!terms.every(([r]) => ok(radios[r]))) continue;
    let f = 0;
    let spreadKHz = 0;
    for (const [r, k] of terms) {
      f += k * radios[r].txMHz;
      spreadKHz += Math.abs(k) * radios[r].widthKHz;
    }
    f = Math.abs(f);
    radios.forEach((v, victim) => {
      if (!ok(v)) return;
      const offsetKHz = (f - v.rxMHz) * 1000;
      if (Math.abs(offsetKHz) > (v.widthKHz + spreadKHz) / 2) return;
      hits.push({
        victim,
        formula: formulaOf(terms, radioLetter),
        sources: terms.map(([r]) => r),
        order,
        kind,
        productMHz: f,
        offsetKHz,
        level: kind === "intermod" && order % 2 === 1 ? "likely" : "possible",
      });
    });
  }
  // Transmitters near another radio's receiver: the receiver can be desensed (deafened) by the nearby carrier.
  radios.forEach((tx, t) => {
    if (!ok(tx)) return;
    radios.forEach((rx, v) => {
      if (v === t || !ok(rx)) return;
      const offsetKHz = (tx.txMHz - rx.rxMHz) * 1000;
      if (Math.abs(offsetKHz) / 1000 > rx.rxMHz * SPACING_SHARE) return;
      const same = Math.abs(offsetKHz) <= (tx.widthKHz + rx.widthKHz) / 2;
      hits.push({
        victim: v,
        formula: radioLetter(t),
        sources: [t],
        order: 1,
        kind: "spacing",
        productMHz: tx.txMHz,
        offsetKHz,
        level: same ? "likely" : "possible",
      });
    });
  });
  return hits.sort((a, b) => (a.level === b.level ? 0 : a.level === "likely" ? -1 : 1) || a.victim - b.victim || a.order - b.order);
}
