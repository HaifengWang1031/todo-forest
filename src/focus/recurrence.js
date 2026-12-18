// Pure daily schedule, streak and checklist rules for the focus garden. No
// herdr or gpui imports and no user-facing words: views format their results
// through strings.js.
import { daysInMonth, isDayKey, shiftDay, weekdayIndex } from "./stats.js";
import { MAX_SUB_ITEMS, cleanRemoteId, cleanText, dayOf } from "./text.js";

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
