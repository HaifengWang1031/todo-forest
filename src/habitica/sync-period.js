// The periodic Habitica sync interval: bounds, presets, cleaning and
// conversion to milliseconds. Kept apart from the planner so the store, the
// settings action and the view depend on the domain rule, not on the scheduler.

export const PERIOD_HOURS_MIN = 1;
export const PERIOD_HOURS_MAX = 168;
export const PERIOD_HOURS_DEFAULT = 24;
export const PERIOD_HOURS_STEPS = [1, 2, 4, 6, 12, 24, 48, 72, 168];

// Only a finite number (or a non-empty numeric string) is a period; anything
// else — null, "", whitespace, booleans, arrays — falls back to the default.
export function cleanPeriodHours(value) {
  let n = NaN;
  if (typeof value === "number") n = value;
  else if (typeof value === "string" && value.trim() !== "") n = Number(value);
  if (!Number.isFinite(n)) return PERIOD_HOURS_DEFAULT;
  return Math.min(PERIOD_HOURS_MAX, Math.max(PERIOD_HOURS_MIN, Math.round(n)));
}

export function periodMsForHours(hours) {
  return cleanPeriodHours(hours) * 60 * 60 * 1000;
}

export function stepPeriodHours(current, dir) {
  const cur = cleanPeriodHours(current);
  if (dir > 0) return PERIOD_HOURS_STEPS.find((h) => h > cur) ?? cur;
  const lower = PERIOD_HOURS_STEPS.filter((h) => h < cur);
  return lower.length ? lower[lower.length - 1] : cur;
}
