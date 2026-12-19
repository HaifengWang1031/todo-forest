// Small, neutral normalisation helper for timezone offsets, shared by the API
// mapping layer and the stored sync-state schema. Pure functions only, with no
// imports, so both layers point here instead of the mapping layer depending
// on the state layer. Remote ids are cleaned by focus/text.js.

// Habitica's preferences.timezoneOffset is (UTC - local) in minutes: -480 for
// UTC+8. Conversions use that sign so a local midnight maps to the right
// instant in the user's own timezone.
export function normalizeTimezoneOffset(raw) {
  if (raw === null || raw === undefined || raw === "" || typeof raw === "boolean") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const minutes = Math.round(n);
  return Math.abs(minutes) <= 840 ? minutes : null;
}

// Habitica's preferences.dayStart is the hour (0-24) at which the user's day
// rolls over. Missing or out-of-range values mean midnight, like Habitica's
// own sanitizer (fractional hours are kept).
export function normalizeDayStart(raw) {
  if (raw === null || raw === undefined || raw === "" || typeof raw === "boolean") return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 24) return 0;
  return n;
}
