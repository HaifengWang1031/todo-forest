// Small, neutral normalisation helpers shared by the API mapping layer and
// the stored sync-state schema: Habitica remote ids and timezone offsets.
// Pure functions only, with no imports, so both layers point here instead of
// the mapping layer depending on the state layer.

export const REMOTE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function cleanRemoteId(raw) {
  if (typeof raw !== "string") return "";
  const text = raw.trim();
  return REMOTE_ID_RE.test(text) ? text : "";
}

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
