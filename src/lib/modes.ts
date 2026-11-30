// Modes and voice quality. The path a signal takes doesn't depend on its
// modulation; how much signal the receiver needs does. A radio's datasheet
// sensitivity is quoted at the edge of working (12 dB SINAD for FM: voice
// through heavy hiss), so planning to it plans for barely readable audio. The
// voice quality choice adds what it takes to be understood without repeats
// (Readable) or heard cleanly (Clear). The figures are rule-of-thumb and lean
// cautious. Data and hopping radios quote sensitivity at a working error rate
// for their waveform, so they take no allowance, and hopping isn't counted as
// extra range: each hop is a narrow channel with the same noise.

export type ModeId = "fm-narrow" | "fm-wide" | "am" | "ssb" | "digital" | "data";
export type VoiceQuality = "threshold" | "readable" | "clear";

export interface Mode {
  id: ModeId;
  name: string;
  /** True for voice modes, which take a voice quality allowance. */
  voice: boolean;
  /** Extra signal above the datasheet sensitivity for Readable and Clear voice, dB. */
  readableDb: number;
  clearDb: number;
  /** What the datasheet figure means for this mode, and a typical value, for the note under the fields. */
  note: string;
}

export const MODES: readonly Mode[] = [
  { id: "fm-narrow", name: "FM, narrow (12.5 kHz)", voice: true, readableDb: 5, clearDb: 10, note: "FM sensitivity is quoted at 12 dB SINAD, voice through heavy hiss. A typical narrowband radio is about −119 dBm." },
  { id: "fm-wide", name: "FM, wide (25 kHz)", voice: true, readableDb: 5, clearDb: 10, note: "FM sensitivity is quoted at 12 dB SINAD, voice through heavy hiss. A typical wideband radio is about −116 dBm, 3 dB less than narrow." },
  { id: "am", name: "AM", voice: true, readableDb: 5, clearDb: 10, note: "AM sensitivity is quoted at 10 dB signal to noise and is usually about 10 dB worse than FM on the same radio, often near −107 dBm. Use the AM figure, not the FM one." },
  { id: "ssb", name: "SSB", voice: true, readableDb: 5, clearDb: 10, note: "SSB sensitivity is quoted at 10 dB signal to noise, often near −120 dBm." },
  { id: "digital", name: "Digital voice", voice: true, readableDb: 3, clearDb: 6, note: "Digital voice sensitivity is quoted at a bit error rate (often 5%) where audio starts to break up; it stays clear until close to that point, then drops out." },
  { id: "data", name: "Data or frequency hopping", voice: false, readableDb: 0, clearDb: 0, note: "Enter the sensitivity for the waveform and data rate you'll run. Frequency hopping isn't counted as extra range: it helps against fading and interference, not distance." },
];

export const VOICE_QUALITIES: readonly { id: VoiceQuality; name: string }[] = [
  { id: "threshold", name: "Threshold (datasheet)" },
  { id: "readable", name: "Readable" },
  { id: "clear", name: "Clear" },
];

/** A mode by id; FM narrow for anything unknown. */
export function findMode(id: string): Mode {
  return MODES.find((m) => m.id === id) ?? MODES[0];
}

/** A stored value as a voice quality; Readable for anything unknown. */
export function asVoiceQuality(v: string): VoiceQuality {
  return VOICE_QUALITIES.some((q) => q.id === v) ? (v as VoiceQuality) : "readable";
}

/** Extra signal the receiver needs above its datasheet sensitivity for a mode and voice quality, dB. */
export function qualityAllowanceDb(modeId: string, quality: string): number {
  const mode = findMode(modeId);
  if (!mode.voice) return 0;
  const q = asVoiceQuality(quality);
  return q === "clear" ? mode.clearDb : q === "readable" ? mode.readableDb : 0;
}

/** The allowance in words for the results, or "" when there is none. */
export function allowanceWords(modeId: string, quality: string): string {
  const db = qualityAllowanceDb(modeId, quality);
  return db > 0 ? `+${db} dB for ${asVoiceQuality(quality)} voice` : "";
}
