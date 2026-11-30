import { describe, expect, it } from "vitest";
import { asSkyChoice, resolveSky, skyForHour } from "./sky";

describe("skyForHour", () => {
  it("splits the day into morning, afternoon, dusk and night", () => {
    expect(skyForHour(4)).toBe("night");
    expect(skyForHour(5)).toBe("morning");
    expect(skyForHour(10)).toBe("morning");
    expect(skyForHour(11)).toBe("afternoon");
    expect(skyForHour(17)).toBe("afternoon");
    expect(skyForHour(18)).toBe("morning");
    expect(skyForHour(19)).toBe("morning");
    expect(skyForHour(20)).toBe("night");
    expect(skyForHour(0)).toBe("night");
  });
});

describe("resolveSky", () => {
  it("follows the clock on Auto and keeps a fixed choice", () => {
    const noon = new Date(2026, 5, 1, 12, 0);
    expect(resolveSky("auto", noon)).toBe("afternoon");
    expect(resolveSky("night", noon)).toBe("night");
  });
});

describe("asSkyChoice", () => {
  it("treats anything unknown as Auto", () => {
    expect(asSkyChoice("morning")).toBe("morning");
    expect(asSkyChoice("noon")).toBe("auto");
    expect(asSkyChoice(null)).toBe("auto");
  });
});
