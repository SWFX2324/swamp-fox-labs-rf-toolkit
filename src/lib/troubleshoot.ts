// The "Can't talk" troubleshooter's content: what's wrong, as the operator
// sees it, and the checks for it in the order worth trying, most likely and
// quickest first. Each check is something to look at or do in a minute or two.

export interface Check {
  id: string;
  /** What to check, as a short instruction. */
  title: string;
  /** How, in a line or two. */
  how: string;
  /** A tool page that helps, by its address after the "#". */
  tool?: { hash: string; label: string };
}

export interface Symptom {
  id: string;
  /** What the operator sees. */
  label: string;
  /** The checks, by id, in the order to try them. */
  checks: string[];
}

export const CHECKS: Record<string, Check> = {
  channel: {
    id: "channel",
    title: "Same frequency or channel",
    how: "Read the frequency off both radios, not the channel number: channel 3 on one radio can be a different frequency on another.",
  },
  offset: {
    id: "offset",
    title: "Repeater offset and direction",
    how: "Through a repeater, both radios need the same offset (shift) and direction. Talking direct, turn the offset off on both.",
  },
  mode: {
    id: "mode",
    title: "Same mode",
    how: "FM, AM, SSB and digital modes don't hear each other. Also match narrow or wide FM: a mismatch sounds quiet or distorted.",
  },
  digital: {
    id: "digital",
    title: "Same digital settings",
    how: "Digital and hopping radios must match exactly: mode, network or group ID, encryption key, and hopping set if used.",
  },
  time: {
    id: "time",
    title: "Clock in sync",
    how: "Hopping and some encrypted modes need both radios' time within a few seconds. Set the time again from the same source.",
  },
  squelch: {
    id: "squelch",
    title: "Squelch and receive tone",
    how: "A receive tone (CTCSS or DCS) the other radio doesn't send keeps your speaker shut. Turn the receive tone off, or open the squelch, to test.",
  },
  txTone: {
    id: "txTone",
    title: "Transmit tone",
    how: "If the other radio or the repeater listens for a tone, send the same one. Without it they hear nothing from you.",
  },
  volume: {
    id: "volume",
    title: "Volume, mute and headset",
    how: "Turn the volume up and unmute. Unplug the headset or speaker-mic to test the radio's own speaker.",
  },
  mic: {
    id: "mic",
    title: "Microphone and PTT",
    how: "Watch for the transmit light when you key. Try without the headset or speaker-mic: a bad cable or PTT is common.",
  },
  power: {
    id: "power",
    title: "Battery and power setting",
    how: "Swap in a charged battery: a weak one can receive fine but sag when you transmit. Set transmit power to high.",
  },
  antenna: {
    id: "antenna",
    title: "Antenna on, right band, tight",
    how: "Make sure the antenna is for this band, screwed down tight and not broken. A loose or wrong antenna can cost more than 20 dB.",
    tool: { hash: "antenna", label: "Antenna" },
  },
  coax: {
    id: "coax",
    title: "Coax and connectors",
    how: "Look for crushed or kinked coax and loose or wet connectors. With an SWR meter, much over 2:1 means a fault.",
    tool: { hash: "coax", label: "Coax" },
  },
  polarization: {
    id: "polarization",
    title: "Antennas the same way up",
    how: "Both antennas vertical (or both horizontal). One upright and one lying flat can lose 20 dB or more.",
  },
  move: {
    id: "move",
    title: "Move a few steps",
    how: "Signals that bounce off buildings and trees fade in and out every few feet. Step a few meters and try again.",
  },
  height: {
    id: "height",
    title: "Get higher, get out",
    how: "Step out of the vehicle or building, move to higher ground, or raise the antenna. Hills and buildings in the path block VHF and UHF.",
    tool: { hash: "link", label: "Link Analysis" },
  },
  range: {
    id: "range",
    title: "Within range?",
    how: "Check the path on the map with real terrain. If it's beyond range, use a relay, a higher site, more power or a better antenna.",
    tool: { hash: "link", label: "Link Analysis" },
  },
  noise: {
    id: "noise",
    title: "Noise or another transmitter nearby",
    how: "Generators, vehicle electronics, inverters and other radios close by can drown out a weak signal. Move away or switch them off to test.",
  },
  doubling: {
    id: "doubling",
    title: "Someone else talking",
    how: "Two stations keying at once block each other, and a stuck PTT holds the channel. Listen before you key.",
  },
  otherEnd: {
    id: "otherEnd",
    title: "Other station on and listening",
    how: "Confirm by another way (phone, messenger, schedule) that they're on, on the right channel, and at the radio.",
  },
  timeout: {
    id: "timeout",
    title: "Transmit time limit",
    how: "Many radios and repeaters cut you off after a set time on the air. Keep transmissions short.",
  },
  changed: {
    id: "changed",
    title: "What changed?",
    how: "New spot, new battery, someone changed a setting, an antenna knocked loose, rain on the trees. Start with whatever changed.",
  },
  wet: {
    id: "wet",
    title: "Weather and wet trees",
    how: "Wet leaves soak up more signal than dry ones, especially at UHF. A link that worked dry can fail in rain.",
  },
  network: {
    id: "network",
    title: "Same network settings",
    how: "Mesh and data radios need the same frequency, channel width, network name or ID, and key. Check firmware versions match.",
  },
  margin: {
    id: "margin",
    title: "Enough signal for the data rate",
    how: "Data radios drop to slower rates, then drop the link, as signal falls. Check the link's margin and rate on the map.",
    tool: { hash: "mesh", label: "Mesh Planner" },
  },
};

export const SYMPTOMS: Symptom[] = [
  {
    id: "nothing",
    label: "Nobody hears anybody",
    checks: ["channel", "mode", "digital", "squelch", "volume", "antenna", "power", "otherEnd", "offset", "time", "height", "range", "polarization"],
  },
  {
    id: "cantHear",
    label: "They hear me, I can't hear them",
    checks: ["volume", "squelch", "offset", "noise", "antenna", "move", "height", "polarization"],
  },
  {
    id: "notHeard",
    label: "I hear them, they can't hear me",
    checks: ["mic", "power", "txTone", "offset", "antenna", "coax", "timeout", "height", "polarization"],
  },
  {
    id: "broken",
    label: "Broken, scratchy or dropping out",
    checks: ["move", "height", "polarization", "power", "antenna", "coax", "noise", "mode", "doubling", "range"],
  },
  {
    id: "stopped",
    label: "It worked, now it doesn't",
    checks: ["changed", "power", "antenna", "channel", "time", "height", "wet", "noise"],
  },
  {
    id: "data",
    label: "Data or mesh link won't connect",
    checks: ["network", "digital", "time", "antenna", "coax", "margin", "height", "noise"],
  },
];

/** The checks for a symptom, in order. */
export function checksFor(symptomId: string): Check[] {
  const s = SYMPTOMS.find((x) => x.id === symptomId);
  return s ? s.checks.map((id) => CHECKS[id]).filter((c): c is Check => !!c) : [];
}
