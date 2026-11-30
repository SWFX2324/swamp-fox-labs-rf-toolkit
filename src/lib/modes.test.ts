import { describe, expect, it } from "vitest";
import { allowanceWords, asVoiceQuality, findMode, qualityAllowanceDb } from "./modes";

describe("qualityAllowanceDb", () => {
  it("adds nothing at the datasheet threshold", () => {
    expect(qualityAllowanceDb("fm-narrow", "threshold")).toBe(0);
  });

  it("adds more for clearer voice", () => {
    expect(qualityAllowanceDb("fm-narrow", "readable")).toBe(5);
    expect(qualityAllowanceDb("fm-narrow", "clear")).toBe(10);
    expect(qualityAllowanceDb("digital", "readable")).toBe(3);
  });

  it("adds nothing for data or hopping radios", () => {
    expect(qualityAllowanceDb("data", "clear")).toBe(0);
    expect(qualityAllowanceDb("hopping", "readable")).toBe(0);
  });

  it("treats unknown values as FM narrow and Readable", () => {
    expect(findMode("telegraph").id).toBe("fm-narrow");
    expect(asVoiceQuality("")).toBe("readable");
    expect(qualityAllowanceDb("", "")).toBe(5);
  });
});

describe("allowanceWords", () => {
  it("says what was added, or nothing", () => {
    expect(allowanceWords("am", "clear")).toBe("+10 dB for clear voice");
    expect(allowanceWords("data", "clear")).toBe("");
    expect(allowanceWords("fm-wide", "threshold")).toBe("");
  });
});
