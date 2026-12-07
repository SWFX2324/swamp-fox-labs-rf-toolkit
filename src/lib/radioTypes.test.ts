import { describe, expect, it } from "vitest";
import { cleanPreset, ladder } from "./radioPresets";
import { typicalRadios } from "./radioTypes";

describe("typical radios", () => {
  it("are valid presets that survive cleaning unchanged", () => {
    for (const scope of ["coverage", "mesh"] as const) {
      for (const p of typicalRadios(scope)) expect(cleanPreset(p)).toEqual(p);
    }
  });

  it("give the voice classes rising power and a sensitivity", () => {
    const watts = typicalRadios("coverage").map((p) => Number(p.power));
    expect(watts).toEqual([5, 20, 50, 50]);
    for (const p of typicalRadios("coverage")) expect(Number(p.sens)).toBeLessThan(-110);
  });

  it("give the IP mesh node a ladder where faster rates need more signal", () => {
    const node = typicalRadios("mesh").find((p) => p.id === "typ-ipmesh")!;
    const rungs = ladder(node);
    for (let i = 1; i < rungs.length; i++) expect(rungs[i - 1].sensDbm).toBeGreaterThan(rungs[i].sensDbm);
  });

  it("hands out copies, so editing one doesn't change the next", () => {
    const a = typicalRadios("mesh");
    a[1].rates[0].sens = "-1";
    expect(typicalRadios("mesh")[1].rates[0].sens).toBe("-88");
  });
});
