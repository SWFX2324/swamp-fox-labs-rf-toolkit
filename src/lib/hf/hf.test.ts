import { describe, expect, it } from "vitest";
import { MAP_FILE_BYTES, MAP_VALUES, packIonos, unpackIonos } from "./ionosPack";
import { parseReport } from "./hfEngine";
import { HF_MODES, buildInput, hfQuality, readResult } from "./hfPlan";

describe("HF engine support", () => {
  it("packs an ionosphere map losslessly", () => {
    // A synthetic map: smooth values with some noise, in the ITU file's layout.
    const file = new Uint8Array(MAP_FILE_BYTES);
    const view = new DataView(file.buffer);
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let a = 0; a < 2; a++) {
      const start = a === 0 ? 5 : 5 + MAP_VALUES * 4 + 10;
      for (let i = 0; i < MAP_VALUES; i += 997) view.setFloat32(start + i * 4, (a ? 3 : 8) + Math.sin(i / 24) + rand() * 0.01, true);
    }
    view.setFloat32(5 + 24 * 4, -1.5e-7, true);
    const back = unpackIonos(packIonos(file));
    expect(back.length).toBe(MAP_FILE_BYTES);
    expect(back.every((v, i) => v === file[i])).toBe(true);
  });

  it("refuses a file of the wrong size", () => {
    expect(() => packIonos(new Uint8Array(10))).toThrow();
    expect(() => unpackIonos(new Uint8Array(10))).toThrow();
  });

  it("reads a report's rows by column label", () => {
    const report = `
******************************** Data Format ***********************************

Column 01: Month
Column 02: Hour
Column 03: Frequency (MHz)
Column 04: BCR - Basic circuit reliability (%)

************************** End Data Format ********************************

************************ Calculated Parameters ****************************

05, 02,   14.000,  12.18
05, 04,   14.000,  24.45

************************ End Calculated Parameters ****************************
`;
    const rows = parseReport(report);
    expect(rows.length).toBe(2);
    expect(rows[1]).toEqual({ Month: "05", Hour: "04", "Frequency (MHz)": "14.000", "BCR - Basic circuit reliability (%)": "24.45" });
  });
});


describe("HF Planner input and results", () => {
  it("writes an ITURHFProp input for all 24 hours", () => {
    const text = buildInput({ tx: { lat: 35.6, lon: -82.55 }, rx: { lat: 34.25, lon: -82.55 }, year: 2026, month: 12, ssn: 100, powerW: 20, freqsMHz: [3.5, 5.3], mode: HF_MODES[0], noise: "RURAL", txGainDbi: 0, rxGainDbi: 2, reliabilityPct: 90 });
    expect(text).toContain("Path.hour 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24");
    expect(text).toContain("Path.frequency 3.5,5.3");
    expect(text).toContain("Path.txpower -16.99");
    expect(text).toContain("RXGOS 2");
    expect(text).toContain('Path.ManMadeNoise "RURAL"');
    expect(text).toContain("UR.lng -82.55");
  });

  it("reads rows into hours with frequencies in the order asked", () => {
    const row = (hour: string, freq: string, bcr: string) => ({
      Month: "12", Hour: hour, "Frequency (MHz)": freq, "D - Path distance (km)": "150.26", "OPMUF - Operation MUF (MHz)": "8.87",
      "SNR - Median signal-to-noise ratio (dB)": "13.28", "SNRXXp - Signal-to-noise ratio at 90% of month": "-1.76", "BCR - Basic circuit reliability (%)": bcr,
    });
    const r = readResult([row("24", "5.300", "57.81"), row("24", "3.500", "48.37"), row("01", "3.500", "40")], [3.5, 5.3]);
    expect(r.distanceKm).toBeCloseTo(150.26);
    expect(r.hours[0].cells.map((c) => c.freqMHz)).toEqual([3.5, 5.3]);
    expect(r.hours[0].opMuf).toBeCloseTo(8.87);
    expect(r.hours[1].cells[0].bcr).toBe(40);
    expect([hfQuality(95), hfQuality(60), hfQuality(10)]).toEqual(["good", "marginal", "poor"]);
  });
});
