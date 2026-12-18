// Pure text, id, calendar-day and clock helpers for the focus garden. No
// herdr or gpui imports and no user-facing words: views format their results
// through strings.js.

export const TEXT_LIMIT = 120;
export const NOTE_LIMIT = 200;
export const MAX_SUB_ITEMS = 20;

const REMOTE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// One line of task text: whitespace collapsed, clipped by code point.
export function cleanText(raw, limit = TEXT_LIMIT) {
  const flat = String(raw ?? "").replace(/\s+/g, " ").trim();
  const max = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.round(Number(limit)) : TEXT_LIMIT;
  return Array.from(flat).slice(0, max).join("");
}

export function newId(prefix, now = Date.now(), rand = Math.random) {
  return prefix + "_" + now.toString(36) + Math.floor(rand() * 0x100000000).toString(36).padStart(6, "0");
}

export function cleanRemoteId(raw) {
  if (typeof raw !== "string") return "";
  const text = raw.trim();
  return REMOTE_ID_RE.test(text) ? text : "";
}

// Local calendar day as "YYYY-MM-DD".
export function dayOf(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}
