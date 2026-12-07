// Plain-language help for every input, shown behind the ⓘ next to each label,
// and which fields count as "advanced" (hidden in Simple mode). Keys are the
// inputs' name attributes. Typical values are rules of thumb, not specs.

import type { FieldGuide } from "./fieldHelp";
import { modelAdvanced, modelHelp } from "./modelFields";

const shared = {
  freq:
    "The operating frequency. Higher frequencies lose more signal over distance and are blocked more easily by terrain, trees and buildings.",
  power:
    "Transmitter output power at the radio's antenna jack. Handhelds are often 1–5 W, mobiles 25–50 W, and HaLow or Wi-Fi radios well under 1 W. Pick W, mW or dBm (30 dBm is 1 W).",
  gain:
    "How much the antenna focuses signal compared with an ideal antenna that radiates equally everywhere. A handheld rubber duck is about 0–2 dBi, a quarter-wave whip about 2 dBi, a base collinear 5–9 dBi and a Yagi 7–14 dBi. If the datasheet says dBd, add 2.15.",
  coax:
    "The cable between the radio and the antenna. Thinner cable loses more, especially at higher frequencies and on longer runs. Pick None if the antenna mounts straight on the radio.",
  coaxLength: "Length of that cable run, end to end.",
  otherLoss:
    "Anything else in line: connectors, adapters, a lightning arrestor, filters or a duplexer. Allow about 0.1–0.2 dB per connector pair and 0.5–1 dB for a duplexer.",
  height:
    "Height of the antenna above the ground where it stands, not above sea level. Higher antennas see farther and clear more terrain.",
  distance: "Straight-line distance between the two antennas.",
  extraLoss:
    "Any known loss you want to add on top, such as being inside a vehicle or building (roughly 10–20 dB). If you've picked an Environment, it already covers the general surroundings, so don't count those again.",
  environment:
    "A rough estimate of the loss from what surrounds your antennas, applied at both ends: open water, fields or desert (low antennas lose signal to ground reflections), light vegetation or suburbs, cities, or dense forest and jungle. It grows with frequency and fades away once an antenna clears the clutter. It can't see that a path runs through forest then open field, and it's less reliable under about 800 ft. Based on ITU-R P.2108; Open Water, Open Fields and Desert use the same ITU category, as do Light Vegetation and Suburban. Dense Vegetation instead follows ITU-R P.833's measurements in woodland: an antenna below the canopy (see Tree height) is worked from its real height, not the treetops, and loses about 6 dB more at 50 MHz, 10 dB at 150 MHz and 15 dB at 400 MHz. Auto (satellite map) reads a 10 m satellite land-cover map (Impact Observatory, Microsoft and Esri) and picks the profile at each end separately: trees count as Dense Vegetation, crops and grassland as Open Fields, built-up areas as Suburban or Urban by how built-up the area is. It needs a connection the first time for each area, or an area saved for offline.",
  treeHeight:
    "Average height of the tree canopy around your antennas. Mature pine in the southeastern US often stands 70–90 ft. An antenna below it counts as inside the woods: it loses the ITU-R P.833 woodland loss and its path is worked from its real height. An antenna above it loses nothing to the trees. Leave it blank for the 20 m (66 ft) default.",
  mode:
    "How the radios talk. The path doesn't depend on it, but the signal the receiver needs does, so enter each radio's sensitivity for this mode from its datasheet. FM is quoted at 12 dB SINAD; AM is usually about 10 dB worse than FM on the same radio, so use its AM figure. Data and hopping radios quote sensitivity for their waveform and data rate. Frequency hopping isn't counted as extra range: it helps against fading and interference, not distance.",
  voiceQuality:
    "How good the voice should be. Datasheet sensitivity is the edge of working: voice through heavy hiss. Readable adds about 5 dB (3 dB for digital voice) so speech is understood without repeats; Clear adds about 10 dB (6 dB digital). Threshold plans to the datasheet figure alone. Data and hopping take no allowance.",
  sensitivity:
    "The weakest signal the receiver can still decode, from its datasheet, as a negative number in dBm. More negative is more sensitive. A VHF handheld is often around −120 dBm; a HaLow node around −95 to −105 dBm depending on data rate.",
  fade:
    "Extra signal to keep in reserve for weather, foliage, movement and fading. 10 dB is a good start; use 20 dB for links that must not drop.",
  location:
    "Where this end of the link is. Press the crosshair for GPS, type coordinates (decimal lat/lon or MGRS), or tap the map.",
  slot:
    "The satellite's orbital position from your access documents, such as 101W or 28.2E. Geostationary satellites sit over the equator at that longitude.",
};

const patternHelp =
  "The shape of the antenna's beam. Omni sends the same way in every direction; a sector covers a wedge (its beamwidth); Directional is a Yagi, panel or dish, with a beam that narrows as its gain rises. Antenna gain is the peak, on the beam; off the beam the app takes away what the pattern loses there, down to about 20–25 dB behind it. Higher-gain antennas also have a thinner beam up and down, so they can miss ground right under a tall mast.";
const aimHelp =
  "The compass direction the antenna faces, in degrees from true north: 0 is north, 90 east, 180 south, 270 west. A phone compass reads magnetic north; the SatCom Pointing Tool shows the difference (declination) for your area.";
const tiltHelp =
  "How far the beam points below the horizon, in degrees: built-in (electrical) tilt plus any mechanical tilt. 0 is level. A few degrees of downtilt fills in close to a tall site at the cost of reach. Leave 0 if you don't know it.";
const kFactorHelp =
  "How much the air bends signals back toward the earth, used for the line-of-sight and Fresnel checks and the radio horizon. 4/3 is the normal atmosphere. 2/3 is the bad case, a few percent of the time, when the earth effectively bulges higher; microwave links are often planned to stay clear even then. It doesn't change the Longley-Rice loss, which has its own atmosphere model. Every tab uses it; on the MANET Mesh Planner it also decides whether a good link is drawn as clear line of sight (solid) or obstructed (long dashes).";

export const linkBudgetGuide: FieldGuide = {
  help: {
    mode: shared.mode,
    voiceQuality: shared.voiceQuality,
    txName: "A name for this site, such as a hilltop or call sign. It labels the pin on the map, the terrain profile, the 3D view and exported KMZ files.",
    rxName: "A name for this site, such as a hilltop or call sign. It labels the pin on the map, the terrain profile, the 3D view and exported KMZ files.",
    relayName: "A name for this site, such as a hilltop or call sign. It labels the pin on the map, the terrain profile, the 3D view and exported KMZ files.",
    relayPower: "What the relay transmits, on both hops: to each site as it passes their traffic on.",
    relayCable: "All the loss between the relay radio and its antenna: coax, connectors, duplexer or couplers. It counts on both hops, receiving and sending.",
    relayGain: "The relay antenna's gain, used for both hops. A relay often uses an omni so it hears both sites.",
    relayHeight: "The relay antenna's height above the ground where it stands. A taller relay mast is often what makes a hop close.",
    relaySens: "The weakest signal the relay can still decode from either site. Settings' sensitivity derating applies here too.",
    freq: shared.freq,
    txPower: `${shared.power} Both sites transmit in a two-way link; this is Site A's.`,
    rxPower: "What Site B transmits back to Site A. A 5 W manpack talking to a 50 W base is the classic case where talk-back is the weaker direction.",
    txSens: "The weakest signal Site A can still decode, for the reply from Site B. Settings' sensitivity derating applies.",
    txCable: shared.coax,
    txCableLen: shared.coaxLength,
    txOther: shared.otherLoss,
    txGain: shared.gain,
    txHeight: `${shared.height} Used for the radio horizon and the terrain check.`,
    environment: shared.environment,
    treeHeight: shared.treeHeight,
    buildings:
      "Adds the buildings the path between Site A and Site B runs through, as solid blocks on the terrain, from OpenStreetMap outlines. Most have no height mapped; those count as 7 m (23 ft). A building holding a site is left out, and so are buildings within 50 m (165 ft) of a site whose Environment is Light Vegetation, Suburban or Urban, which already counts them. Not used for relay hops. It needs a connection the first time for each path; the path keeps them for offline use.",
    extraLoss: shared.extraLoss,
    rxGain: shared.gain,
    rxHeight: shared.height,
    rxCable: shared.coax,
    rxCableLen: shared.coaxLength,
    rxOther: shared.otherLoss,
    rxSens: shared.sensitivity,
    fadeMargin: `${shared.fade} It sets the max range and the margin rating.`,
    txLoc: shared.location,
    rxLoc: shared.location,
    climate: `${modelHelp.climate} Kept in Settings: a change here applies on every tab.`,
    ground: `${modelHelp.ground} Kept in Settings: a change here applies on every tab.`,
  },
  advanced: [
    "txCable",
    "txCableLen",
    '[data-show="txCable"]',
    '[data-out="txCableNote"]',
    "txOther",
    "extraLoss",
    "rxCable",
    "rxCableLen",
    '[data-show="rxCable"]',
    '[data-out="rxCableNote"]',
    "rxOther",
    "fadeMargin",
  ],
};

export const meshGuide: FieldGuide = {
  help: {
    freq: shared.freq,
    power: shared.power,
    gain: shared.gain,
    cable: `Cable, connector and adapter loss at each node. ${shared.otherLoss}`,
    sens: shared.sensitivity,
    fade: `${shared.fade} Links that keep it count as solid.`,
    environment: shared.environment,
    treeHeight: shared.treeHeight,
    height: `${shared.height} Each node can override it in the node list.`,
    trafficPattern:
      "What the mesh carries, to estimate how busy the air gets. Everyone to a gateway: each node sends to one node, like video to a command post. Voice net: one talker heard by all, each node sending it on once. Custom flows: streams you list. Every transmission keeps the air busy at every node that can hear it.",
    gwRate: "What each node sends to the gateway, as user data.",
    voiceRate: "The voice stream's data rate, such as a digital voice codec's.",
    chanWidth:
      "The channel width to plan at. The preset's rates and sensitivities are for the width it was entered at; at another width they scale: twice the width carries twice the rate and needs 3 dB more signal. Blank uses the preset's width.",
    placeGoal:
      "What one more node should do. Join split groups links groups that can't reach each other. Firm up the weakest link strengthens the weakest route between any two nodes. Bring routes within the hop limit shortens routes the preset's hop limit cuts off. Connect a chosen node links one node to more of the mesh.",
    placeHeight: "The new node's antenna height. Blank uses the default antenna height. The new node uses the net's radio.",
    reliability: modelHelp.reliability,
    confidence: modelHelp.confidence,
  },
  advanced: ["fade"],
};

export const coverageGuide: FieldGuide = {
  help: {
    siteName: "What to call the site on the map, in the 3D view and in the KMZ export.",
    site: shared.location,
    radius: "How far out from the site to map. Larger areas take a little longer and use coarser terrain.",
    detail:
      "How many directions to check from the site. Finer detail catches narrow gaps and ridges but takes longer to calculate.",
    freq: shared.freq,
    mode: shared.mode,
    voiceQuality: shared.voiceQuality,
    power: shared.power,
    txGain: shared.gain,
    txCable: `Cable and connector loss between the transmitter and its antenna. ${shared.otherLoss}`,
    txHeight: `${shared.height} This is the transmitter or repeater site.`,
    txPattern: patternHelp,
    txAzimuth: aimHelp,
    txTilt: tiltHelp,
    siteSens: `${shared.sensitivity} This is Site A's receiver, for Site B reaching it.`,
    rxHeight:
      "Antenna height at Site B, the stations you want to reach anywhere on the map: about 5 ft for a handheld, 6–8 ft on a vehicle roof.",
    rxGain: shared.gain,
    rxCable: "Cable loss at Site B. Leave 0 for handhelds.",
    rxPower: "Transmit power at Site B, for it reaching Site A. The map shades only where both ways work: a 5 W handheld answering a 50 W site is 10 dB weaker.",
    sens: `${shared.sensitivity} This is Site B's receiver.`,
    fade: `${shared.fade} Areas that keep it show as solid.`,
    environment: shared.environment,
    treeHeight: shared.treeHeight,
    reliability: modelHelp.reliability,
    confidence: modelHelp.confidence,
  },
  advanced: ["detail", "txTilt", "txCable", "rxGain", "rxCable", "fade", ...modelAdvanced],
};

export const antennaGuide: FieldGuide = {
  help: {
    freq: "The frequency you want the antenna to work on. Pick a band below for a common one.",
    design:
      "The kind of antenna you're building. The drawing and feed notes below change with it. Inverted V: a dipole hung from one center support with the legs sloping down. Sloping long wire: a wire a wavelength or more from a high support down to the radio; terminated with a resistor it points toward the high end, with a tuner it radiates both ways. Jungle 292: a pyramid of three quarter-wave legs hung from a tree limb by the coax, spread at the bottom by a triangle of spacing sticks.",
    cable:
      "The coax you're cutting. Its velocity factor (how fast signal travels in it compared with free space) sets the length.",
    factor:
      "Real antennas resonate a little shorter than the free-space length because of wire thickness and nearby objects. 0.95 suits thin wire; go a little lower for thick tubing. Loops use about 1.02. For coax stubs this is the cable's velocity factor.",
    trimFreq:
      "After cutting to the Cut lengths, the frequency where your SWR meter or analyzer shows the lowest SWR. Lower than your target means the antenna is too long; higher means too short.",
  },
  advanced: ["factor"],
};

export const coaxGuide: FieldGuide = {
  help: {
    freq: shared.freq,
    runLength: shared.coaxLength,
    power: shared.power,
    swr: "Standing wave ratio at the antenna end: how well the antenna matches the cable. 1.0 is perfect, under 1.5 is good, and over 2 wastes noticeable power. Leave 1.0 if you don't know it.",
    connectors: shared.otherLoss,
    cable: "The cable you have or are considering. The table compares every cable for the same run.",
  },
  advanced: ["swr", "connectors"],
};

export const satPointingGuide: FieldGuide = {
  help: {
    site: shared.location,
    slot: shared.slot,
    offset:
      "Most small VSAT dishes are offset-fed: the beam points higher than the dish face, often by 17–25°. The angle is on the reflector's datasheet. Leave 0 for a round, center-fed dish.",
  },
  advanced: ["offset"],
};

export const satLinkGuide: FieldGuide = {
  help: {
    site: "Where your dish is. Press the crosshair for GPS or type coordinates (decimal lat/lon or MGRS). Filled in from the SatCom Pointing Tool if you've used it.",
    slot: shared.slot,
    band: "The satellite band. Picking one fills in typical uplink and downlink frequencies and clear-sky losses.",
    upGHz: "Your transmit (uplink) frequency from the access plan.",
    downGHz: "Your receive (downlink) frequency from the access plan.",
    dish: "Reflector diameter, as on the dish label or datasheet (for example 1.2 m).",
    efficiency: "How well the dish turns its size into gain. 55–70% is typical; 65% is a good default.",
    power:
      "Output power of the BUC, the transmitter mounted on the dish arm. Common Ku VSAT sizes are 2–8 W.",
    txFeed: "Loss in the cable or waveguide between the BUC and the feed horn. Usually under 0.5 dB when the BUC sits on the feed.",
    pointing:
      "How far off the satellite the dish may sit after peaking. 0.1–0.2° is good practice for a small dish; bigger dishes need tighter pointing.",
    lnbK: "LNB noise from its datasheet. Noise figure converts to temperature: 0.6 dB is about 42 K, 0.8 dB about 59 K, 1.0 dB about 75 K.",
    antK: "Noise the dish picks up from the sky and ground in clear weather: about 30–50 K at Ku and moderate elevation.",
    rxFeed: "Loss between the feed horn and the LNB. Usually small.",
    satGt:
      "How well the satellite can hear your signal from where you are. Higher is better. G/T compares the antenna's gain (G) with the receiver's noise temperature (T), and it changes with your location. Find it in your access documents or on the satellite's G/T footprint map, or ask the satellite controller.",
    satEirp:
      "The satellite's downlink power for the forward carrier (the gateway to you) toward your location, in dBW. Ask the satellite controller; the footprint map shows the whole transponder, which is more.",
    retEirp:
      "The satellite's downlink power for your return carrier toward the gateway, in dBW: your carrier's share of the transponder, from the access plan or the network operator.",
    gwGt:
      "How well the gateway's large dish hears the satellite. About 30–40 dB/K for a large Ku gateway dish. The network operator can give the figure.",
    gwEirp:
      "The gateway's uplink power for the forward carrier, in dBW. Gateways transmit strongly, so this rarely limits the forward direction.",
    symbolRate: "Your return carrier's symbol rate (you to the gateway), in megasymbols per second, from the access plan.",
    modcod:
      "Modulation and forward error correction (FEC) for your return carrier, such as QPSK 3/4. DVB-S2 options come first; DVB-S and BPSK add 7/8 and the low-power BPSK settings. Higher orders carry more data but need a stronger signal. Enter what your access authorization states: running a different one needs the gateway's approval first.",
    fwdSymbolRate: "The forward carrier's symbol rate (the gateway to you), in megasymbols per second. Usually much higher than the return.",
    fwdModcod: "Modulation and FEC for the forward carrier, as your access authorization states. The gateway sets it.",
    implLoss: "How far a real modem falls short of the ideal. 0.5–1 dB is typical.",
    upLoss: "Atmosphere and rain loss on the uplink. Add rain fade here to plan for bad weather: heavy rain can take 3–6 dB at Ku and 10 dB or more at Ka.",
    downLoss: "Atmosphere and rain loss on the downlink. Rain also raises the noise the dish sees, which is included.",
  },
  advanced: ["upGHz", "downGHz", "efficiency", "txFeed", "pointing", "lnbK", "antK", "rxFeed", "implLoss", "gwEirp"],
};

export const powerGuide: FieldGuide = {
  help: {
    limit:
      "How much of a generator's rating to plan on using. 80% is a common rule: it leaves room for startup surges, like air conditioners and pumps, and for gear added later. The generator's kVA (kW ÷ 0.8) is checked too.",
  },
  // The load limit shows in both modes: it decides which generator is recommended.
  // Advanced mode adds the power factor column (the CSS hides it in Simple mode;
  // listing it here gives the page its Simple/Advanced switch).
  advanced: [".pf-col"],
};

export const converterGuide: FieldGuide = {
  help: {
    "power-uv":
      "The signal voltage across a 50 Ω receiver input. Receiver sensitivity is often quoted this way, such as 0.25 µV.",
    "mismatch-swr": "Standing wave ratio. 1.0 is a perfect match; above 2 wastes noticeable power.",
    "mismatch-rl": "Return loss: how far below the forward power the reflected power is. Bigger is better; 20 dB is an excellent match.",
    "mismatch-gamma": "Reflection coefficient: the share of voltage reflected, from 0 (none) to 1 (all).",
    "gain-dbd": "Gain compared with a half-wave dipole instead of an ideal isotropic antenna. dBi = dBd + 2.15.",
  },
  advanced: ["power-dbw", "power-uv", "[data-card=\"power\"] .ledger", "[data-card=\"power\"] .about", "mismatch-gamma", "[data-card=\"gain\"] .ledger", "ratio-vr"],
};

export const settingsGuide: FieldGuide = {
  help: {
    reliability: modelHelp.reliability,
    confidence: modelHelp.confidence,
    fadeMarginDb: shared.fade,
    kFactor: kFactorHelp,
    antennaGainDbi:
      "What every antenna starts at on the planning tabs, in dBi. −3 dBi is a fair, slightly cautious figure for whips on portable and vehicle radios at VHF and UHF, which rarely reach their advertised gain without a good ground plane. Change it on a tab for a known antenna, such as a Yagi.",
    defaultHeight: "The height antennas start at on the planning tabs: new links, mesh nodes and coverage sites. About 6 ft suits a radio carried or set on a vehicle.",
    cableLossDb:
      "Flat cable loss at each end, for the MANET Mesh Planner and VHF/UHF Coverage Planner. The VHF/UHF Link Planner works its cable loss from the cable type and length instead.",
    connectorLossDb: "Loss per connector, adapter or coupler. 0.25 dB is a fair figure for each good, clean connection.",
    connectorsPerEnd: "How many connections sit between each radio and its antenna. Two is typical: radio to jumper, jumper to antenna.",
    sensitivityDerateDb:
      "Takes receivers as this much less sensitive than the number you type, applied on every planning tab. Field radios rarely match the bench figure: vehicle and generator noise, nearby emitters and wear all raise the noise floor. Use 0 to plan on the datasheet value.",
    environment: shared.environment,
    fallbackEnvironment:
      "What to use where the land-cover map has no data: offline in an area not saved, before it loads, or if the service fails. Without a fallback those spots would get no clutter at all, the most optimistic answer. Dense Vegetation errs pessimistic.",
    treeHeight: shared.treeHeight,
    climate: modelHelp.climate,
    ground: modelHelp.ground,
    polarization: modelHelp.polarization,
    lidar:
      "Finer terrain for Link paths in the US, from the USGS elevation service. On sends the path's exact points, both ends included, to that service. Off keeps the path on the device and uses the map's terrain tiles, which only show the general area.",
    heightUnit: "Feet or meters for antenna and tree heights on the planning tabs.",
    distanceUnit: "Miles or kilometers for distances and coverage radius on the planning tabs.",
    coordFormat: "How locations are shown and typed: decimal latitude/longitude, or MGRS. The Lat/Lon / MGRS switch in the top bar changes the same setting.",
  },
};
