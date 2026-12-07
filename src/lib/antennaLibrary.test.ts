import { describe, expect, it } from "vitest";
import { libraryAntenna, libraryAntennas, omniDirectivityDbi, omniFields } from "./antennaLibrary";
import { beam, patternLossDb } from "./pattern";

describe("antenna library", () => {
  it("has full cuts that peak at 0 dB and stay within the floor", () => {
    for (const a of libraryAntennas) {
      expect(a.h).toHaveLength(360);
      expect(a.v).toHaveLength(360);
      expect(Math.min(...a.h)).toBe(0);
      expect(Math.min(...a.v)).toBeCloseTo(0, 6);
      expect(Math.max(...a.h, ...a.v)).toBeLessThanOrEqual(40);
      // Plans keep an antenna id only if it is short, lowercase letters and digits.
      expect(a.id).toMatch(/^[a-z0-9]{1,16}$/);
    }
  });

  it("gives the dipole and collinear the directivity the physics says, and never more gain", () => {
    expect(omniDirectivityDbi(omniFields.dipole)).toBeCloseTo(2.15, 1);
    const coll = omniDirectivityDbi(omniFields.collinear);
    expect(coll).toBeGreaterThan(6);
    expect(libraryAntenna("collinear")!.gainDbi).toBeLessThanOrEqual(coll);
    expect(libraryAntenna("dipole")!.gainDbi).toBeLessThanOrEqual(2.15);
  });

  it("makes the collinear's beam narrower than the dipole's", () => {
    const d = libraryAntenna("dipole")!.v;
    const c = libraryAntenna("collinear")!.v;
    // 20° above and below the horizon.
    expect(c[20]).toBeGreaterThan(d[20]);
    expect(c[340]).toBeGreaterThan(d[340]);
    expect(d[20]).toBeLessThan(1);
  });

  it("keeps Yagis' beams in order: more elements, narrower and stronger at the back", () => {
    const [y3, y5, y7] = ["yagi3", "yagi5", "yagi7"].map((id) => libraryAntenna(id)!);
    expect(y3.gainDbi).toBeLessThan(y5.gainDbi);
    expect(y5.gainDbi).toBeLessThan(y7.gainDbi);
    expect(y3.h[40]).toBeLessThan(y7.h[40]);
    expect(y3.h[180]).toBeLessThan(y7.h[180]);
  });

  it("works with the pattern maths like an imported file", () => {
    const yagi = libraryAntenna("yagi5")!;
    const b = beam("directional", yagi.gainDbi, 90, 0, yagi);
    expect(patternLossDb(b, 90, 0)).toBeCloseTo(0, 6);
    expect(patternLossDb(b, 270, 0)).toBeCloseTo(18, 6);
    const whip = libraryAntenna("whip")!;
    const w = beam("omni", whip.gainDbi, 0, 0, whip);
    expect(patternLossDb(w, 123, 0)).toBeCloseTo(0, 6);
    expect(patternLossDb(w, 0, 45)).toBeGreaterThan(2);
  });
});
