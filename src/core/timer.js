// Pure timer, schedule and text helpers for the focus garden. No herdr or
// gpui imports and no user-facing words: testable with node --test, and the
// views turn its results into text through strings.js.
import { daysInMonth, isDayKey, shiftDay, weekdayIndex } from "./stats.js";
import { cleanRemoteId } from "../habitica/sync-normalize.js";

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

export const BREAK_MINUTES = 5;
export const SLEEP_GAP_MS = 20000;
export const HEARTBEAT_MS = 5000;
export const HEARTBEAT_GAP_MS = 20000;
// lastSeenAt is refreshed in memory every heartbeat tick, but writing the
// state file that often multiplies disk writes during a long focus; saving
// at most this often keeps the persisted gap under HEARTBEAT_GAP_MS.
export const HEARTBEAT_SAVE_MS = 15000;
export const STAGE_THRESHOLDS = [0.15, 0.35, 0.6, 0.85];

export const TEXT_LIMIT = 120;
export const NOTE_LIMIT = 200;
export const MAX_SUB_ITEMS = 20;

// Snap any number of minutes to the 5 minute dial grid, clamped to 5..180.
export function clampMinutes(minutes) {
  const n = Number(minutes);
  if (!Number.isFinite(n)) return 25;
  const snapped = MIN_MINUTES + Math.round((n - MIN_MINUTES) / STEP_MINUTES) * STEP_MINUTES;
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, snapped));
}

// One line of task text: whitespace collapsed, clipped by code point.
export function cleanText(raw, limit = TEXT_LIMIT) {
  const flat = String(raw ?? "").replace(/\s+/g, " ").trim();
  const max = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.round(Number(limit)) : TEXT_LIMIT;
  return Array.from(flat).slice(0, max).join("");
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

export function plantArtForTier(tier) {
  const key = tier === "seedling" || tier === "sapling" || tier === "ancient" ? tier : "tree";
  return "mods/todo-forest/art/plant-" + key + ".svg";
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

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

export function newId(prefix, now = Date.now(), rand = Math.random) {
  return prefix + "_" + now.toString(36) + Math.floor(rand() * 0x100000000).toString(36).padStart(6, "0");
}

// Local calendar day as "YYYY-MM-DD".
export function dayOf(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

// ---- dailies (Habitica-style repeating tasks) --------------------------------
// A daily repeats on a schedule and is checked off once per local calendar
// day. It resets by itself when the date changes (no background job needed).
// Each daily keeps its recent completion dates so a streak can be derived and
// unchecking today also takes today's day off the streak. Weekday arrays are
// Monday-first (0 = Mon ... 6 = Sun).
export const DAILY_HISTORY_LIMIT = 400;
export const REPEAT_FREQS = ["daily", "weekly", "monthly", "yearly"];
export const REPEAT_EVERY_MAX = 99;
export const WEEKDAY_COUNT = 7;

function dateSerial(day) {
  const [y, m, d] = day.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

export function normalizeRepeat(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const freq = REPEAT_FREQS.includes(r.freq) ? r.freq : "daily";
  const everyN = Number(r.every);
  const every = Number.isFinite(everyN) ? Math.min(REPEAT_EVERY_MAX, Math.max(1, Math.round(everyN))) : 1;
  const days =
    Array.isArray(r.days) && r.days.length === WEEKDAY_COUNT
      ? r.days.map((v) => !!v)
      : [true, true, true, true, true, true, true];
  const md = Number(r.monthDay);
  const monthDay = Number.isFinite(md) ? Math.min(31, Math.max(1, Math.round(md))) : 1;
  return { freq, every, days, monthDay };
}

// Is the daily due on this local date? Mirrors Habitica's repeat rules:
// daily = every N days from startDate; weekly = chosen weekdays in every Nth
// week from startDate's week; monthly = day-of-month in every Nth month from
// startDate's month; yearly = startDate's month and day in every Nth year.
// Days a month or year does not have fall back to its last day. A paused
// daily is never due.
export function dailyDueOnDay(daily, day) {
  if (!isDayKey(day) || daily?.paused === true) return false;
  const rep = normalizeRepeat(daily?.repeat);
  const hasStart = isDayKey(daily?.startDate);
  if (hasStart && day < daily.startDate) return false;
  const start = hasStart ? daily.startDate : day;
  const [y, m, d] = day.split("-").map(Number);
  if (rep.freq === "daily") {
    return (dateSerial(day) - dateSerial(start)) % rep.every === 0;
  }
  if (rep.freq === "weekly") {
    if (!rep.days[weekdayIndex(day)]) return false;
    const startMonday = shiftDay(start, -weekdayIndex(start));
    const dayMonday = shiftDay(day, -weekdayIndex(day));
    const weeks = Math.round((dateSerial(dayMonday) - dateSerial(startMonday)) / 7);
    return weeks >= 0 && weeks % rep.every === 0;
  }
  if (!hasStart) return false;
  const [sy, sm, sd] = start.split("-").map(Number);
  if (rep.freq === "yearly") {
    const years = y - sy;
    if (years < 0 || years % rep.every !== 0) return false;
    return m === sm && d === Math.min(sd, daysInMonth(y, m));
  }
  const months = (y - sy) * 12 + (m - sm);
  if (months < 0 || months % rep.every !== 0) return false;
  return d === Math.min(rep.monthDay, daysInMonth(y, m));
}

export function dailyDue(daily, now = Date.now()) {
  return dailyDueOnDay(daily, dayOf(now));
}

export function dailyDoneOnDay(daily, day) {
  return !!daily && Array.isArray(daily.doneDays) && daily.doneDays.includes(day);
}

export function dailyDone(daily, now = Date.now()) {
  return dailyDoneOnDay(daily, dayOf(now));
}

// Streak counts consecutive due days completed. Non-due days are skipped (they
// neither add to nor break a streak), today still counts as open while
// unchecked, and the first earlier due day left unchecked ends the streak.
export function dailyStreakOnDay(daily, today) {
  if (daily?.paused === true) return 0;
  const doneDays = Array.isArray(daily?.doneDays) ? daily.doneDays.filter(isDayKey) : [];
  if (!doneDays.length) return 0;
  const done = new Set(doneDays);
  const rep = normalizeRepeat(daily?.repeat);
  if (rep.freq === "weekly" && !rep.days.some(Boolean)) return 0;
  if (rep.freq === "yearly" && !isDayKey(daily?.startDate)) return 0;
  const hasStart = isDayKey(daily?.startDate);
  // Nothing before the earliest recorded day can add to the streak, and the
  // schedule itself starts at startDate, so the walk stops at the later of
  // the two. Every due day in between counts whatever the frequency: a fixed
  // look-back limit would silently cut yearly and long-interval streaks.
  let floor = doneDays.reduce((min, d) => (d < min ? d : min), doneDays[0]);
  if (hasStart && daily.startDate > floor) floor = daily.startDate;
  if (today < floor) return 0;
  let cursor = today;
  let n = 0;
  for (;;) {
    if (hasStart && cursor < daily.startDate) break;
    if (dailyDueOnDay(daily, cursor)) {
      if (done.has(cursor)) n += 1;
      else if (cursor !== today) break;
    }
    if (cursor <= floor) break;
    cursor = shiftDay(cursor, -1);
  }
  return n;
}

export function dailyStreak(daily, now = Date.now()) {
  return dailyStreakOnDay(daily, dayOf(now));
}

// Toggle one daily for today's date, keeping sorted unique days and pruning
// entries older than the history limit. Returns a fresh array.
export function toggleDailyDay(doneDays, now = Date.now()) {
  const today = dayOf(now);
  const set = new Set(Array.isArray(doneDays) ? doneDays : []);
  if (set.has(today)) set.delete(today);
  else set.add(today);
  const cutoff = shiftDay(today, -DAILY_HISTORY_LIMIT);
  return Array.from(set).filter((d) => typeof d === "string" && d >= cutoff).sort();
}

// Language-neutral description of the repeat rule; the views format it.
export function dailyScheduleSpec(daily) {
  const rep = normalizeRepeat(daily?.repeat);
  if (rep.freq === "weekly") {
    const days = rep.days.map((on, i) => (on ? i : -1)).filter((i) => i >= 0);
    if (!days.length) return { kind: "none" };
    if (rep.every === 1 && days.length === WEEKDAY_COUNT) return { kind: "daily", every: 1 };
    return { kind: "weekly", every: rep.every, days };
  }
  if (rep.freq === "monthly") return { kind: "monthly", every: rep.every, monthDay: rep.monthDay };
  if (rep.freq === "yearly") {
    if (!isDayKey(daily?.startDate)) return { kind: "none" };
    const [, m, d] = daily.startDate.split("-").map(Number);
    return { kind: "yearly", every: rep.every, month: m, day: d, clamps: m === 2 && d === 29 };
  }
  return { kind: "daily", every: rep.every };
}

// Cheap key covering everything the views derive from a daily for one day;
// a cache entry is valid while its signature is unchanged.
export function dailySignature(daily, day) {
  const rep = normalizeRepeat(daily?.repeat);
  const days = Array.isArray(daily?.doneDays) ? daily.doneDays : [];
  return [
    day,
    daily?.startDate ?? "",
    daily?.paused === true ? 1 : 0,
    rep.freq,
    rep.every,
    rep.days.map((on) => (on ? 1 : 0)).join(""),
    rep.monthDay,
    days.join(","),
  ].join("|");
}

// ---- sub-items (checklists) ---------------------------------------------------
// A todo's sub-items keep their own done flag; a daily's are checked per day
// and reset with the daily.
export function normalizeSub(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const [i, item] of raw.entries()) {
    if (!item || typeof item.text !== "string") continue;
    const text = cleanText(item.text);
    if (!text) continue;
    let id = typeof item.id === "string" && item.id ? item.id : "s" + i;
    while (seen.has(id)) id += "x";
    seen.add(id);
    const entry = { id, text, done: !!item.done };
    const hid = cleanRemoteId(item.hid);
    if (hid) entry.hid = hid;
    out.push(entry);
    if (out.length >= MAX_SUB_ITEMS) break;
  }
  return out;
}

export function dailySubDoneOnDay(daily, day) {
  if (!daily || daily.subDoneDay !== day || !Array.isArray(daily.subDoneIds)) return [];
  const ids = new Set(normalizeSub(daily.sub).map((s) => s.id));
  return daily.subDoneIds.filter((id) => typeof id === "string" && ids.has(id));
}

export function dailySubDone(daily, now = Date.now()) {
  return dailySubDoneOnDay(daily, dayOf(now));
}

// Returns the { subDoneDay, subDoneIds } a daily should have after toggling.
export function toggleDailySub(daily, subId, now = Date.now()) {
  const today = dayOf(now);
  const current = dailySubDone(daily, now);
  const next = current.includes(subId) ? current.filter((id) => id !== subId) : [...current, subId];
  return { subDoneDay: today, subDoneIds: next };
}

// ---- focus sessions -------------------------------------------------------------
export function createFocus({ minutes, todoId = null, todoText = null, now = Date.now(), rand = Math.random }) {
  const planned = clampMinutes(minutes);
  return {
    id: newId("s", now, rand),
    kind: "focus",
    todoId,
    todoText,
    plannedMinutes: planned,
    startedAt: now,
    endsAt: now + planned * 60000,
    tier: tierForMinutes(planned),
    species: "oak",
    lastSeenAt: now,
  };
}

export function createBreak({ now = Date.now(), rand = Math.random } = {}) {
  return {
    id: newId("b", now, rand),
    kind: "break",
    startedAt: now,
    endsAt: now + BREAK_MINUTES * 60000,
    minutes: BREAK_MINUTES,
  };
}

export function remainingMs(active, now) {
  return Math.max(0, active.endsAt - now);
}

export function progressRatio(active, now) {
  const span = active.endsAt - active.startedAt;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (now - active.startedAt) / span));
}

export function isSleepGap(prev, now, limit = SLEEP_GAP_MS) {
  return now - prev > limit;
}

// Mode "leave": Herdr losing focus withers the tree at once. A tick gap
// longer than SLEEP_GAP_MS means the machine slept; sleep is not leaving.
export function lostFocus({ mode, windowActive, windowPresent, prevTickAt, now }) {
  if (mode !== "leave") return false;
  if (!windowPresent) return false;
  if (windowActive !== false) return false;
  if (isSleepGap(prevTickAt, now)) return false;
  return true;
}

export function needsHeartbeat(active, now, interval = HEARTBEAT_MS) {
  return now - (active.lastSeenAt ?? active.startedAt) >= interval;
}

// Whether a heartbeat tick should also write the state file. lastSeenAt is
// updated every tick; only the save is throttled.
export function heartbeatSaveDue(lastSaveAt, now, interval = HEARTBEAT_SAVE_MS) {
  return now - (Number(lastSaveAt) || 0) >= interval;
}

// What to do with a persisted active session when the mod (re)starts.
export function recoverPlan(active, now, mode, gap = HEARTBEAT_GAP_MS) {
  if (!active) return { type: "none" };
  if (active.kind === "break") {
    return now >= active.endsAt ? { type: "break-done" } : { type: "continue" };
  }
  if (mode === "leave") {
    const seen = active.lastSeenAt ?? active.startedAt;
    if (now - seen > gap) return { type: "wither", cause: "left" };
  }
  if (now >= active.endsAt) return { type: "grow" };
  return { type: "continue" };
}

export function makeSession(active, now, result, cause = null) {
  return {
    id: active.id,
    kind: "focus",
    date: dayOf(now),
    startedAt: active.startedAt,
    endedAt: now,
    plannedMinutes: active.plannedMinutes,
    minutes: result === "grown" ? active.plannedMinutes : 0,
    result,
    cause,
    todoId: active.todoId ?? null,
    todoText: active.todoText ?? null,
    species: active.species ?? "oak",
    tier: active.tier ?? tierForMinutes(active.plannedMinutes),
  };
}
