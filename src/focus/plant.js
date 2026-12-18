// Pure plant, tier and dial-geometry helpers for the focus garden. No herdr
// or gpui imports and no user-facing words: views format their results
// through strings.js.

export const MIN_MINUTES = 5;
export const MAX_MINUTES = 180;
export const STEP_MINUTES = 5;
// 5, 10, ..., 180: 36 stops, ten degrees apart, 12 o'clock is 5 minutes.
export const DIAL_TICKS = (MAX_MINUTES - MIN_MINUTES) / STEP_MINUTES + 1;
export const DIAL_STEP_DEG = 360 / DIAL_TICKS;

// Plant tiers by planned minutes. Labels live in strings.js ("tier.<key>").
export const TIERS = {
  seedling: { size: 40 },
  sapling: { size: 52 },
  big: { size: 64 },
  ancient: { size: 78 },
};
export const TIER_KEYS = Object.keys(TIERS);

const STAGE_THRESHOLDS = [0.15, 0.35, 0.6, 0.85];

// Snap any number of minutes to the 5 minute dial grid, clamped to 5..180.
export function clampMinutes(minutes) {
  const n = Number(minutes);
  if (!Number.isFinite(n)) return 25;
  const snapped = MIN_MINUTES + Math.round((n - MIN_MINUTES) / STEP_MINUTES) * STEP_MINUTES;
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, snapped));
}

export function tierForMinutes(minutes) {
  const n = Number(minutes);
  if (!Number.isFinite(n) || n <= 0) return "sapling";
  if (n <= 20) return "seedling";
  if (n <= 35) return "sapling";
  if (n <= 55) return "big";
  return "ancient";
}

export function tierSize(key) {
  return TIERS[key]?.size ?? TIERS.sapling.size;
}

// Dial centre specimen: the tier picks the drawing, while its size grows
// continuously across the minute band so dragging shows steady growth.
const DIAL_PLANTS = {
  seedling: { from: 5, until: 20, minSize: 40, maxSize: 48 },
  sapling: { from: 25, until: 35, minSize: 50, maxSize: 60 },
  big: { from: 40, until: 55, minSize: 62, maxSize: 74 },
  ancient: { from: 60, until: 180, minSize: 76, maxSize: 82 },
};

export function dialPlant(minutes) {
  const m = clampMinutes(minutes);
  const tier = tierForMinutes(m);
  const spec = DIAL_PLANTS[tier];
  const span = spec.until - spec.from;
  const t = span > 0 ? (m - spec.from) / span : 0;
  const size = Math.round(spec.minSize + Math.min(1, Math.max(0, t)) * (spec.maxSize - spec.minSize));
  return { tier, size };
}

// Focus sessions grow through five stages; map each stage to a plant drawing.
const STAGE_TIERS = ["seedling", "seedling", "sapling", "big", "ancient"];

export function stageForRatio(ratio) {
  let stage = 1;
  for (const t of STAGE_THRESHOLDS) if (ratio >= t) stage++;
  return stage;
}

export function tierForStage(stage) {
  const n = Number.isFinite(Number(stage)) ? Math.round(Number(stage)) : 1;
  return STAGE_TIERS[Math.min(STAGE_TIERS.length, Math.max(1, n)) - 1];
}

// Selectable species. "oak" is the original five drawings and the default
// for saves and sessions from before species were selectable; every other
// entry lives under art/plants/<id>/.
export const SPECIES_IDS = [
  "botanical",
  "geometric",
  "storybook",
  "folk",
  "conifer",
  "almanac",
  "dream",
  "papercut",
  "pine",
  "willow",
  "baobab",
  "ginkgo",
  "maple",
  "cherry",
  "wisteria",
  "bamboo",
  "sunflower",
  "ghost",
  "moon",
  "treehouse",
  "oak",
];

export function cleanSpecies(value) {
  return SPECIES_IDS.includes(value) ? value : "oak";
}

const STAGE_BY_TIER = { seedling: "seedling", sapling: "sapling", big: "tree", ancient: "ancient" };

function speciesArt(species, stage) {
  if (species === "oak") return "mods/todo-forest/art/plant-" + stage + ".svg";
  return "mods/todo-forest/art/plants/" + species + "/plant-" + stage + ".svg";
}

export function plantArt(tier, species = "oak") {
  const stage = STAGE_BY_TIER[tier] ?? "tree";
  return speciesArt(cleanSpecies(species), stage);
}

export function plantWitheredArt(species = "oak") {
  return speciesArt(cleanSpecies(species), "withered");
}

// The default-species lookup kept for callers that do not pick a species.
export function plantArtForTier(tier) {
  return plantArt(tier, "oak");
}

// Dial geometry: 0 degrees is 12 o'clock, clockwise. 5 min sits at 0 degrees
// and 180 min at 350 degrees, leaving a ten degree gap under the top tick.
export function angleForMinutes(minutes) {
  const k = Math.round((clampMinutes(minutes) - MIN_MINUTES) / STEP_MINUTES);
  return (k * DIAL_STEP_DEG) % 360;
}

export function minutesFromAngle(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 25;
  const a = ((n % 360) + 360) % 360;
  const k = ((Math.round(a / DIAL_STEP_DEG) % DIAL_TICKS) + DIAL_TICKS) % DIAL_TICKS;
  return MIN_MINUTES + k * STEP_MINUTES;
}

// Angle of the point (x, y) around (cx, cy), measured clockwise from 12 o'clock.
export function angleFromPoint(x, y, cx, cy) {
  const deg = (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

// Shortest signed turn from one pointer angle to another, in (-180, 180].
export function signedAngleDelta(fromDeg, toDeg) {
  const d = ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
  return d === -180 ? 180 : d;
}

// While dragging, the knob follows the pointer but stops hard at 5 minutes
// (0 degrees) and 180 minutes (350 degrees). Going past 12 o'clock does not
// wrap around to the other end.
export function stepDialAngle(angleDeg, lastRawDeg, rawDeg) {
  const next = angleDeg + signedAngleDelta(lastRawDeg, rawDeg);
  return Math.min(350, Math.max(0, next));
}

export function dialMinutesAtAngle(angleDeg) {
  const n = Number(angleDeg);
  const a = Number.isFinite(n) ? Math.min(350, Math.max(0, n)) : 0;
  return MIN_MINUTES + Math.round(a / DIAL_STEP_DEG) * STEP_MINUTES;
}
