// Pure rules for Habitica's Record Yesterday's Activity (RYA) step: which
// dailies were due on the user's previous logical day and still need a
// confirmation, plus the local-history and snapshot alignment that keeps an
// unconfirmed day from being mistaken for today. No network, UI or state
// persistence imports.

import { cleanText } from "../focus/text.js";
import { DAILY_HISTORY_LIMIT } from "../focus/recurrence.js";
import { daysInMonth, isDayKey, shiftDay, weekdayIndex } from "../focus/stats.js";
import { isoToLocalDay, localDayAt, remoteTaskId, WEEKDAY_KEYS } from "./habitica-mapping.js";

function dateSerial(day) {
  const [y, m, d] = day.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

function numericList(value) {
  if (!Array.isArray(value)) return [];
  return value.map(Number).filter((n) => Number.isFinite(n));
}

// Habitica repeat keys are Monday-first, matching WEEKDAY_KEYS.
function activeWeekdays(remote) {
  const repeat = remote?.repeat;
  if (!repeat || typeof repeat !== "object" || Array.isArray(repeat)) return [];
  const out = [];
  for (let i = 0; i < WEEKDAY_KEYS.length; i++) {
    if (repeat[WEEKDAY_KEYS[i]]) out.push(i);
  }
  return out;
}

// Whether a remote daily is due on a local Habitica calendar day, mirroring
// Habitica's shouldDo(): the start date is local, daily uses whole-day
// intervals, weekly uses weekday names plus week intervals, monthly prefers
// weeks-of-month by weekday, then days-of-month (clamping the end of shorter
// months), then the start date's day, and yearly repeats on the anniversary.
export function remoteDailyDueOnDay(remote, day, timezoneOffset = 0) {
  if (!remote || typeof remote !== "object" || !isDayKey(day)) return false;
  if (remote.type && remote.type !== "daily") return false;
  if (typeof remote.startDate !== "string" || !remote.startDate) return false;
  if (!["daily", "weekly", "monthly", "yearly"].includes(remote.frequency)) return false;
  const every = Number(remote.everyX);
  if (!Number.isFinite(every) || every < 1 || every > 9999) return false;
  const start = isoToLocalDay(remote.startDate, timezoneOffset);
  if (!start || day < start) return false;
  const diffDays = dateSerial(day) - dateSerial(start);
  if (remote.frequency === "daily") return diffDays % every === 0;
  if (remote.frequency === "weekly") {
    const days = activeWeekdays(remote);
    if (!days.includes(weekdayIndex(day))) return false;
    return Math.floor(diffDays / 7) % every === 0;
  }
  const [y, m, d] = day.split("-").map(Number);
  const [sy, sm, sd] = start.split("-").map(Number);
  if (remote.frequency === "yearly") {
    const years = y - sy;
    if (years < 0 || years % every !== 0) return false;
    return m === sm && d === sd;
  }
  const months = (y - sy) * 12 + (m - sm);
  if (months < 0 || months % every !== 0) return false;
  const weeksRaw = remote.weeksOfMonth;
  const daysRaw = remote.daysOfMonth;
  if (weeksRaw != null && !Array.isArray(weeksRaw)) return false;
  if (daysRaw != null && !Array.isArray(daysRaw)) return false;
  const weeks = numericList(weeksRaw).filter((n) => n >= 0 && n <= 4);
  if (weeks.length > 0) {
    const days = activeWeekdays(remote);
    if (!days.includes(weekdayIndex(day))) return false;
    return weeks.includes(Math.floor((d - 1) / 7));
  }
  if (Array.isArray(weeksRaw) && weeksRaw.length > 0) return false;
  const monthDays = numericList(daysRaw).filter((n) => n >= 1 && n <= 31);
  if (monthDays.length > 0) {
    if (monthDays.includes(d)) return true;
    return d === daysInMonth(y, m) && d < 31 && monthDays.some((n) => n >= d);
  }
  if (Array.isArray(daysRaw) && daysRaw.length > 0) return false;
  return d === Math.min(sd, daysInMonth(y, m));
}

// Whether a remote task is part of yesterday's RYA: a non-group daily that
// did not opt out and was due on the pending day. Completed tasks are only
// history-worthy under the same rules, so an off-schedule tick never leaks
// into a local doneDays entry.
function ryaEligible(raw, day, timezoneOffset) {
  if (!raw || typeof raw !== "object" || !isDayKey(day)) return false;
  if (raw.group && typeof raw.group === "object" && raw.group.id) return false;
  if (raw.type && raw.type !== "daily") return false;
  if (raw.yesterDaily === false) return false;
  return remoteDailyDueOnDay(raw, day, timezoneOffset);
}

// The pending day and the dailies Habitica's RYA screen would list: not a
// group task, not already completed, yesterDaily not disabled, and due on the
// previous logical day. completedIds records what was already checked off so
// post-cron imports can keep that day in local history.
export function ryaPlan(dailies, { now = Date.now(), timezoneOffset = 0, dayStart = 0 } = {}) {
  const candidates = [];
  const completedIds = [];
  if (!Array.isArray(dailies)) return { day: null, candidates, completedIds };
  const today = localDayAt(now, timezoneOffset, dayStart);
  const day = today ? shiftDay(today, -1) : null;
  if (!day) return { day: null, candidates, completedIds };
  const list = dailies;
  const seen = new Set();
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const id = remoteTaskId(raw);
    if (!id || seen.has(id)) continue;
    if (!ryaEligible(raw, day, timezoneOffset)) continue;
    seen.add(id);
    if (raw.completed === true) {
      completedIds.push(id);
      continue;
    }
    candidates.push({ id, text: cleanText(raw.text) });
  }
  return { day, candidates, completedIds };
}

// While the previous day is unconfirmed, today has not started on Habitica:
// drop a polluted completion of today from linked dailies, align the pending
// day's local history and snapshot with what the remote task actually shows,
// and leave unlinked or missing remote tasks alone.
export function applyRyaPendingState(state, { day, today, remoteById, timezoneOffset = 0 } = {}) {
  if (!state || !isDayKey(day) || !remoteById || typeof remoteById.get !== "function") return;
  for (const daily of state.dailies ?? []) {
    const id = daily?.habitica?.id;
    if (typeof id !== "string" || !id) continue;
    const raw = remoteById.get(id);
    if (!raw || typeof raw !== "object") continue;
    if (raw.group && typeof raw.group === "object" && raw.group.id) continue;
    const done = ryaEligible(raw, day, timezoneOffset) && raw.completed === true;
    const set = new Set((Array.isArray(daily.doneDays) ? daily.doneDays : []).filter(isDayKey));
    if (isDayKey(today) && today !== day) set.delete(today);
    if (done) set.add(day);
    else set.delete(day);
    daily.doneDays = Array.from(set).sort().slice(-DAILY_HISTORY_LIMIT);
    const snap = daily.habitica.snapshot;
    if (snap && typeof snap === "object") {
      snap.doneDay = day;
      snap.done = done;
    }
  }
}

// After cron has run and the refreshed tasks have been merged/imported, keep
// the confirmed (or previously completed) pending day in local history without
// touching the new day's snapshot.
export function applyRyaHistory(state, day, ids) {
  if (!state || !isDayKey(day) || !(ids instanceof Set) || ids.size === 0) return;
  for (const daily of state.dailies ?? []) {
    const id = daily?.habitica?.id;
    if (typeof id !== "string" || !ids.has(id)) continue;
    const set = new Set((Array.isArray(daily.doneDays) ? daily.doneDays : []).filter(isDayKey));
    if (set.has(day)) continue;
    set.add(day);
    daily.doneDays = Array.from(set).sort().slice(-DAILY_HISTORY_LIMIT);
  }
}

// A linked daily cannot be checked off locally while yesterday is waiting for
// confirmation: a local completion would be indistinguishable from today's.
export function ryaBlocksDaily(state, daily, ready = true) {
  if (ready !== true) return false;
  if (state?.habitica?.rya?.needed !== true) return false;
  return typeof daily?.habitica?.id === "string" && daily.habitica.id.length > 0;
}
