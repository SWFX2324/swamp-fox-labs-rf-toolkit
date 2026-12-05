import { describe, expect, it } from "vitest";
import { pickAleSet, pickBackups, setScore } from "./ale";

describe("ALE planning", () => {
  // Three frequencies: a night one, a day one, and one that's marginal all day.
  const rel = Array.from({ length: 24 }, (_, h) => {
    const day = h >= 7 && h < 19;
    return [day ? 10 : 95, day ? 95 : 5, 60];
  });

  it("picks the frequencies that cover day and night", () => {
    expect(pickAleSet(rel, 2).sort()).toEqual([0, 1]);
  });

  it("stops when nothing more helps", () => {
    expect(pickAleSet(rel, 5).length).toBe(2);
  });

  it("adds to an existing list", () => {
    expect(pickAleSet(rel, 2, [0])).toEqual([1]);
    expect(setScore(rel, [0, 1])).toBeGreaterThan(setScore(rel, [0, 2]));
  });

  it("picks only from the candidates given", () => {
    expect(pickAleSet(rel, 3, [], [1, 2])).toEqual([1, 2]);
  });

  it("adds backups for the hours a channel carries", () => {
    // A second night frequency, a little weaker than the first.
    const more = rel.map((row, h) => [...row, h >= 7 && h < 19 ? 5 : 92]);
    expect(pickBackups(more, 1, [0, 1])).toEqual([3]);
  });
});
