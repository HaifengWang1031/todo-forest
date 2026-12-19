// Pure conversions between the mod's tasks and Habitica's API shapes
// (snapshots, repeat schedules and create payloads). The sync metadata schema
// that is stored in state.json lives in sync-state.js. No herdr, gpui or
// network imports, so the store, the merge engine and the tests can all rely
// on it.

import { MAX_SUB_ITEMS, NOTE_LIMIT, cleanRemoteId, cleanText } from "../focus/text.js";
import { normalizeRepeat } from "../focus/recurrence.js";
import { isDayKey } from "../focus/stats.js";
import { normalizeDayStart, normalizeTimezoneOffset } from "./sync-normalize.js";

// Habitica's repeat keys, Monday-first like the mod's weekday arrays.
export const WEEKDAY_KEYS = ["m", "t", "w", "th", "f", "s", "su"];

export function remoteTaskId(raw) {
  if (!raw || typeof raw !== "object") return "";
  return cleanRemoteId(raw.id) || cleanRemoteId(raw._id);
}

export function localDayToIso(day, timezoneOffset = 0) {
  if (!isDayKey(day)) return null;
  const [y, m, d] = day.split("-").map(Number);
  const offset = normalizeTimezoneOffset(timezoneOffset) ?? 0;
  return new Date(Date.UTC(y, m - 1, d) + offset * 60000).toISOString();
}

// The logical day in the user's Habitica timezone at an instant: their
// timezoneOffset is (UTC - local), so local time is now - offset. Before the
// custom day-start hour the logical day is still the previous calendar day.
export function localDayAt(now, timezoneOffset = 0, dayStart = 0) {
  const offset = normalizeTimezoneOffset(timezoneOffset) ?? 0;
  const ms = Number(now);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms - offset * 60000);
  const start = normalizeDayStart(dayStart);
  if (start > 0 && d.getUTCHours() < start) {
    d.setUTCDate(d.getUTCDate() - 1);
  }
  const p = (n) => String(n).padStart(2, "0");
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate());
}

export function isoToLocalDay(value, timezoneOffset = 0) {
  if (typeof value !== "string" || !value) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const offset = normalizeTimezoneOffset(timezoneOffset) ?? 0;
  const d = new Date(ms - offset * 60000);
  const p = (n) => String(n).padStart(2, "0");
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate());
}

// ---- repeat schedule ---------------------------------------------------------

export function scheduleFromLocal(daily) {
  return {
    startDate: isDayKey(daily?.startDate) ? daily.startDate : null,
    repeat: normalizeRepeat(daily?.repeat),
  };
}

export function scheduleFromRemote(remote, timezoneOffset = 0) {
  const startDate = isoToLocalDay(remote?.startDate, timezoneOffset);
  const freq = ["daily", "weekly", "monthly", "yearly"].includes(remote?.frequency) ? remote.frequency : "weekly";
  const everyRaw = Number(remote?.everyX);
  const every = Number.isFinite(everyRaw) ? Math.min(99, Math.max(1, Math.round(everyRaw))) : 1;
  const rawRepeat = remote?.repeat && typeof remote.repeat === "object" ? remote.repeat : {};
  const days = WEEKDAY_KEYS.map((key) => (key in rawRepeat ? rawRepeat[key] !== false : true));
  const daysOfMonth = Array.isArray(remote?.daysOfMonth)
    ? remote.daysOfMonth.map(Number).find((n) => Number.isFinite(n) && n >= 1 && n <= 31)
    : undefined;
  let monthDay = 1;
  if (daysOfMonth !== undefined) monthDay = Math.round(daysOfMonth);
  else if (startDate) monthDay = Number(startDate.slice(8, 10));
  return { startDate, repeat: normalizeRepeat({ freq, every, days, monthDay }) };
}

// Only the fields the frequency actually uses take part: weekdays for
// weekly, month day for monthly. (Habitica keeps stale sibling fields when
// the frequency changes, and a weekly rule's month day is irrelevant.)
export function schedulesEqual(a, b) {
  if (!a || !b) return false;
  if ((a.startDate ?? null) !== (b.startDate ?? null)) return false;
  const ra = normalizeRepeat(a.repeat);
  const rb = normalizeRepeat(b.repeat);
  if (ra.freq !== rb.freq || ra.every !== rb.every) return false;
  if (ra.freq === "weekly") return ra.days.every((on, i) => on === rb.days[i]);
  if (ra.freq === "monthly") return ra.monthDay === rb.monthDay;
  return true;
}

// The mod's monthly rule and its UI can hold one day of the month and no
// week-of-month list; Habitica tasks using more than that cannot be written
// without destroying part of their rule, so their schedule is left untouched.
export function remoteScheduleSupported(remote) {
  if (!remote || typeof remote !== "object") return true;
  if (remote.frequency !== "monthly") return true;
  const days = Array.isArray(remote.daysOfMonth)
    ? remote.daysOfMonth.map(Number).filter((n) => Number.isFinite(n) && n >= 1 && n <= 31)
    : [];
  if (days.length > 1) return false;
  const weeks = Array.isArray(remote.weeksOfMonth) ? remote.weeksOfMonth.filter((n) => Number.isFinite(Number(n))) : [];
  return weeks.length === 0;
}

export function schedulePatch(schedule, timezoneOffset = 0) {
  const rep = normalizeRepeat(schedule?.repeat);
  const patch = { frequency: rep.freq, everyX: rep.every };
  if (isDayKey(schedule?.startDate)) patch.startDate = localDayToIso(schedule.startDate, timezoneOffset);
  if (rep.freq === "weekly") {
    const repeat = {};
    WEEKDAY_KEYS.forEach((key, i) => {
      repeat[key] = rep.days[i];
    });
    patch.repeat = repeat;
  }
  if (rep.freq === "monthly") {
    patch.daysOfMonth = [rep.monthDay];
    patch.weeksOfMonth = [];
  }
  return patch;
}

// ---- task snapshots ----------------------------------------------------------
// A snapshot is the last state both sides agreed on; the sync engine compares
// both the local task and the remote task against it to tell who changed.

export function localSubsSnapshot(todo) {
  return (Array.isArray(todo?.sub) ? todo.sub : [])
    .filter((s) => s && typeof s.text === "string")
    .slice(0, MAX_SUB_ITEMS)
    .map((s) => ({
      id: typeof s.id === "string" ? s.id : "",
      hid: cleanRemoteId(s.hid),
      text: cleanText(s.text),
      done: s.done === true,
    }))
    .filter((s) => s.text);
}

export function remoteChecklistSnapshot(remote) {
  const list = Array.isArray(remote?.checklist) ? remote.checklist : [];
  const out = [];
  for (const item of list) {
    if (out.length >= MAX_SUB_ITEMS) break;
    if (!item || typeof item !== "object") continue;
    const hid = cleanRemoteId(item.id);
    const text = cleanText(item.text);
    if (!hid || !text) continue;
    out.push({ hid, text, done: item.completed === true });
  }
  return out;
}

export function todoLocalSnapshot(todo) {
  return {
    text: cleanText(todo?.text),
    note: cleanText(todo?.note, NOTE_LIMIT),
    done: todo?.done === true,
    subs: localSubsSnapshot(todo),
  };
}

export function todoRemoteSnapshot(remote) {
  return {
    text: cleanText(remote?.text),
    note: cleanText(remote?.notes, NOTE_LIMIT),
    done: remote?.completed === true,
    subs: remoteChecklistSnapshot(remote),
  };
}

export function dailyLocalSnapshot(daily, day) {
  return {
    text: cleanText(daily?.text),
    note: cleanText(daily?.note, NOTE_LIMIT),
    startDate: isDayKey(daily?.startDate) ? daily.startDate : null,
    repeat: normalizeRepeat(daily?.repeat),
    doneDay: isDayKey(day) ? day : null,
    done: Array.isArray(daily?.doneDays) && daily.doneDays.includes(day),
  };
}

export function dailyRemoteSnapshot(remote, timezoneOffset, day) {
  const sched = scheduleFromRemote(remote, timezoneOffset);
  return {
    text: cleanText(remote?.text),
    note: cleanText(remote?.notes, NOTE_LIMIT),
    startDate: sched.startDate,
    repeat: sched.repeat,
    doneDay: isDayKey(day) ? day : null,
    done: remote?.completed === true,
  };
}

// ---- create payloads ---------------------------------------------------------

export function todoCreatePayload(todo) {
  const checklist = (Array.isArray(todo?.sub) ? todo.sub : [])
    .slice(0, MAX_SUB_ITEMS)
    .map((s) => ({ text: cleanText(s?.text), completed: s?.done === true }))
    .filter((s) => s.text);
  return {
    type: "todo",
    text: cleanText(todo?.text),
    notes: cleanText(todo?.note, NOTE_LIMIT),
    checklist,
  };
}

export function dailyCreatePayload(daily, timezoneOffset = 0) {
  return {
    type: "daily",
    text: cleanText(daily?.text),
    notes: cleanText(daily?.note, NOTE_LIMIT),
    ...schedulePatch(scheduleFromLocal(daily), timezoneOffset),
  };
}
