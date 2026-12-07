// Typical radios: generic classes with round, typical numbers, added to a
// tool's presets in one tap as a starting point. They name no product. Once
// added they're ordinary presets, so replace the numbers with your radio's
// datasheet. Sensitivities are typical datasheet figures; Settings' receiver
// derating is applied on top, as for any preset.

import type { RadioPreset } from "./radioPresets";

type Scope = "mesh" | "coverage";

const voice = (id: string, name: string, power: string, sens: string, cable = ""): RadioPreset => ({
  id,
  name,
  power,
  powerUnit: "W",
  sens,
  ...(cable ? { cable } : {}),
  rateUnit: "kbps",
  rates: [],
  sharedChannel: true,
});

const TYPICAL: Record<Scope, RadioPreset[]> = {
  // Narrowband FM voice: sensitivity at 12 dB SINAD.
  coverage: [
    voice("typ-handheld", "Typical handheld, 5 W", "5", "-116"),
    voice("typ-manpack", "Typical manpack, 20 W", "20", "-118"),
    voice("typ-vehicle", "Typical vehicle, 50 W", "50", "-118", "1"),
    voice("typ-base", "Typical base, 50 W", "50", "-119", "2"),
  ],
  mesh: [
    {
      id: "typ-lora",
      name: "Typical LoRa mesh node, 160 mW",
      power: "160",
      powerUnit: "mW",
      sens: "-126",
      hopLimit: "3",
      bandwidth: "0.25",
      rateUnit: "kbps",
      rates: [{ rate: "1", sens: "-126", name: "Long range" }],
      sharedChannel: true,
    },
    {
      id: "typ-ipmesh",
      name: "Typical IP mesh node, 1 W",
      power: "1",
      powerUnit: "W",
      bandwidth: "5",
      efficiency: "65",
      hopDelay: "5",
      rateUnit: "Mbps",
      rates: [
        { rate: "1.6", sens: "-88", name: "BPSK 1/2" },
        { rate: "4.9", sens: "-83", name: "QPSK 3/4" },
        { rate: "9.8", sens: "-77", name: "16-QAM 3/4" },
        { rate: "14.6", sens: "-71", name: "64-QAM 3/4" },
      ],
      sharedChannel: true,
    },
  ],
};

/** The typical radios for a tool, as fresh copies. */
export const typicalRadios = (scope: Scope): RadioPreset[] => TYPICAL[scope].map((p) => ({ ...p, rates: p.rates.map((r) => ({ ...r })) }));
