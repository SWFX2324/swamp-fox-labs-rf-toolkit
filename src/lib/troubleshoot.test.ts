import { describe, expect, it } from "vitest";
import { CHECKS, SYMPTOMS, checksFor } from "./troubleshoot";

describe("troubleshooter content", () => {
  it("lists only checks that exist, each once per symptom", () => {
    for (const s of SYMPTOMS) {
      for (const id of s.checks) expect(CHECKS[id], `${s.id}: ${id}`).toBeDefined();
      expect(new Set(s.checks).size).toBe(s.checks.length);
      expect(checksFor(s.id).length).toBe(s.checks.length);
    }
  });

  it("uses every check somewhere", () => {
    const used = new Set(SYMPTOMS.flatMap((s) => s.checks));
    for (const id of Object.keys(CHECKS)) expect(used.has(id), id).toBe(true);
  });

  it("returns nothing for an unknown symptom", () => {
    expect(checksFor("nope")).toEqual([]);
  });
});
