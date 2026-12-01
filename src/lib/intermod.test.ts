import { describe, expect, it } from "vitest";
import { type SiteRadio, cositeHits } from "./intermod";

const radio = (name: string, txMHz: number, rxMHz = txMHz, widthKHz = 12.5): SiteRadio => ({ name, txMHz, rxMHz, widthKHz });

describe("cositeHits", () => {
  it("finds 2A − B landing on a third radio's receiver", () => {
    // 2 × 150.000 − 151.000 = 149.000
    const hits = cositeHits([radio("A", 150), radio("B", 151, 160), radio("C", 170, 149)]);
    const im = hits.find((h) => h.kind === "intermod" && h.victim === 2)!;
    expect(im.formula).toBe("2×A − B");
    expect(im.order).toBe(3);
    expect(im.level).toBe("likely");
    expect(im.productMHz).toBeCloseTo(149, 6);
  });

  it("finds A + B − C", () => {
    // 150 + 152 − 151.5 = 150.5
    const hits = cositeHits([radio("A", 150, 160), radio("B", 152, 161), radio("C", 151.5, 162), radio("D", 175, 150.5)]);
    expect(hits.some((h) => h.victim === 3 && h.formula === "A + B − C")).toBe(true);
  });

  it("counts a product's width when it's just off channel", () => {
    // 2 × 150 − 151 = 149.000; a receiver at 149.010 with 12.5 kHz channels:
    // the product is 37.5 kHz wide, so it overlaps within (12.5 + 37.5) / 2 = 25 kHz.
    const near = cositeHits([radio("A", 150), radio("B", 151, 160), radio("C", 170, 149.01)]);
    expect(near.some((h) => h.kind === "intermod" && h.victim === 2)).toBe(true);
    const far = cositeHits([radio("A", 150), radio("B", 151, 160), radio("C", 170, 149.03)]);
    expect(far.some((h) => h.kind === "intermod" && h.victim === 2)).toBe(false);
  });

  it("flags a VHF transmitter's third harmonic on a UHF receiver", () => {
    const hits = cositeHits([radio("A", 150), radio("B", 460, 450)]);
    const h = hits.find((x) => x.kind === "harmonic")!;
    expect(h.formula).toBe("3×A");
    expect(h.level).toBe("possible");
  });

  it("flags a transmitter close to another radio's receiver", () => {
    const hits = cositeHits([radio("A", 150), radio("B", 152, 151)]);
    expect(hits.some((h) => h.kind === "spacing" && h.victim === 1)).toBe(true);
    expect(cositeHits([radio("A", 150), radio("B", 450)]).some((h) => h.kind === "spacing")).toBe(false);
  });

  it("finds nothing for well-spread simplex radios", () => {
    expect(cositeHits([radio("A", 41), radio("B", 146.52), radio("C", 446)])).toEqual([]);
  });

  it("skips radios with missing frequencies", () => {
    expect(cositeHits([radio("A", 150), radio("B", 0)])).toEqual([]);
  });
});
