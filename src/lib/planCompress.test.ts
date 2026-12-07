import { describe, expect, it } from "vitest";
import { compactShareUrl, expandShareHash, shareHashFromScan } from "./planCompress";
import { decodePlan, encodePlan } from "./plans";

const plan = {
  settings: { freq: "146.52", freqUnit: "MHz" },
  nodes: Array.from({ length: 10 }, (_, i) => ({ name: `Node ${i + 1}`, lat: 32.7 + i / 100, lon: -79.9 - i / 100, height: "10" })),
};

describe("QR share links", () => {
  it("round-trips a plan through the deflated form", async () => {
    const url = `https://example.test/app/#mesh?plan=${encodePlan(plan)}`;
    const short = await compactShareUrl(url);
    expect(short).toMatch(/#mesh\?pz=/);
    expect(short.length).toBeLessThan(url.length);
    const back = await expandShareHash(short.slice(short.indexOf("#")));
    const encoded = /\?plan=(.+)$/.exec(back!)![1];
    expect(decodePlan(encoded, ["freq", "freqUnit"])).toEqual(plan);
  });

  it("leaves a link without a plan alone", async () => {
    expect(await compactShareUrl("https://example.test/#mesh")).toBe("https://example.test/#mesh");
  });

  it("rejects garbage", async () => {
    expect(await expandShareHash("#mesh?pz=notdeflated")).toBeUndefined();
    expect(await expandShareHash("#mesh?plan=abc")).toBeUndefined();
  });

  it("reads a scanned link for a known tool only", () => {
    expect(shareHashFromScan("https://x.test/app/#mesh?pz=abc_-", ["mesh", "link"])).toBe("#mesh?pz=abc_-");
    expect(shareHashFromScan("https://x.test/app/#evil?pz=abc", ["mesh"])).toBeUndefined();
    expect(shareHashFromScan("hello", ["mesh"])).toBeUndefined();
    expect(shareHashFromScan("https://x.test/#mesh?pz=a<b", ["mesh"])).toBeUndefined();
  });
});

describe("a full mesh plan in one QR code", () => {
  it("fits, and reads back through a QR reader", async () => {
    const { default: qrcode } = await import("qrcode-generator");
    const { default: jsQR } = await import("jsqr");
    const url = await compactShareUrl(`https://swfx2324.github.io/swamp-fox-labs-rf-toolkit/beta/#mesh?plan=${encodePlan(plan)}`);
    const qr = qrcode(0, "L");
    qr.addData(url);
    qr.make();
    // Draw it 4 pixels per module with a quiet zone, as an image a camera would see.
    const n = qr.getModuleCount();
    const cell = 4;
    const size = (n + 8) * cell;
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (qr.isDark(r, c))
          for (let y = 0; y < cell; y++)
            for (let x = 0; x < cell; x++) {
              const i = (((r + 4) * cell + y) * size + (c + 4) * cell + x) * 4;
              data[i] = data[i + 1] = data[i + 2] = 0;
            }
    expect(jsQR(data, size, size)?.data).toBe(url);
  });
});

describe("expandShareHash size limit", () => {
  it("refuses a link that expands past the limit, and keeps one under it", async () => {
    const pack = async (n: number) => {
      const plan = btoa("a".repeat(n)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const url = await compactShareUrl(`https://x.test/#mesh?plan=${plan}`);
      return url.slice(url.indexOf("#"));
    };
    expect(await expandShareHash(await pack(1_000_000))).toBeUndefined();
    expect(await expandShareHash(await pack(3000))).toMatch(/^#mesh\?plan=/);
  });
});
