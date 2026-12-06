import { describe, expect, it } from "vitest";

// The tools' code needs a browser to load, so this reads their source: each
// entry in the list must name the same id, title, short title and aliases as
// the tool's own definition.
const sources = import.meta.glob<string>("./*.ts", { query: "?raw", import: "default", eager: true });
const indexSource = sources["./index.ts"]!;

describe("tool list", () => {
  const entries = [...indexSource.matchAll(/\{ id: "([^"]+)"(.*?)load: \(\) => import\("\.\/(\w+)"\)\.then\(\(m\) => m\.(\w+)\) \}/g)];

  it("lists every tool", () => {
    expect(entries.length).toBe(18);
  });

  for (const [, id, rest, file, exported] of entries) {
    it(`matches ${id}'s own names`, () => {
      const src = sources[`./${file}.ts`]!;
      const start = src.indexOf(`export const ${exported}: Calculator = {`);
      expect(start, `${file} defines ${exported}`).toBeGreaterThanOrEqual(0);
      const own = src.slice(start, start + 600);
      expect(own).toContain(`id: "${id}"`);
      for (const field of ["title", "shortTitle"]) {
        const v = new RegExp(`${field}: "([^"]+)"`).exec(rest)?.[1];
        const mine = new RegExp(String.raw`\n\s*${field}: "([^"]+)"`).exec(own)?.[1];
        expect(mine, `${id} ${field}`).toBe(v);
      }
      expect(/aliases: (\[[^\]]*\])/.exec(own)?.[1], `${id} aliases`).toBe(/aliases: (\[[^\]]*\])/.exec(rest)?.[1]);
      expect(/inTabBar: (\w+)/.exec(own)?.[1], `${id} inTabBar`).toBe(/inTabBar: (\w+)/.exec(rest)?.[1]);
    });
  }
});
