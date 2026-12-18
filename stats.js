// Pure date and statistics helpers for the focus garden. No herdr or gpui
// imports and no user-facing words: the views format results via strings.js.

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDayKey(value) {
  return typeof value === "string" && DAY_KEY_RE.test(value);
}

// Add whole days to a "YYYY-MM-DD" key, crossing months and years.
export function shiftDay(day, delta) {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + delta));
  const p = (n) => String(n).padStart(2, "0");
  return t.getUTCFullYear() + "-" + p(t.getUTCMonth() + 1) + "-" + p(t.getUTCDate());
}

// Monday = 0 ... Sunday = 6.
export function weekdayIndex(day) {
  const [y, m, d] = day.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthKey(day) {
  return String(day).slice(0, 7);
}

export function recordGrown(data, session) {
  data.sessions.push(session);
  data.totals.trees += 1;
  data.totals.minutes += session.minutes;
  const s = data.streak;
  if (s.lastDay === session.date) {
    // already counted today
  } else if (s.lastDay === shiftDay(session.date, -1)) {
    s.current += 1;
    s.lastDay = session.date;
  } else {
    s.current = 1;
    s.lastDay = session.date;
  }
  if (s.current > s.longest) s.longest = s.current;
  return data;
}

export function recordWithered(data, session) {
  data.sessions.push(session);
  data.totals.withered += 1;
  return data;
}

// A streak still counts while its last grown day is today or yesterday.
export function displayStreak(streak, today) {
  if (!streak || !streak.current) return 0;
  if (streak.lastDay === today || streak.lastDay === shiftDay(today, -1)) return streak.current;
  return 0;
}

export function lastDays(today, n = 7) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(shiftDay(today, -i));
  return out;
}

export function sessionsOn(sessions, day) {
  return sessions.filter((s) => s.kind === "focus" && s.date === day);
}

// day -> that day's focus sessions, oldest first. One pass over the list, so
// the forest and the week strip share it instead of each rescanning.
export function groupByDay(sessions) {
  const map = new Map();
  for (const s of sessions) {
    if (s.kind !== "focus" || typeof s.date !== "string") continue;
    let list = map.get(s.date);
    if (!list) map.set(s.date, (list = []));
    list.push(s);
  }
  for (const list of map.values()) list.sort((a, b) => a.endedAt - b.endedAt);
  return map;
}

// Grown, withered and minutes for one day's focus sessions.
export function summarizeDay(list) {
  let grown = 0;
  let withered = 0;
  let minutes = 0;
  for (const s of list) {
    if (s.result === "grown") {
      grown += 1;
      minutes += s.minutes || 0;
    } else {
      withered += 1;
    }
  }
  return { grown, withered, minutes };
}

export function daySummary(sessions, day) {
  return summarizeDay(sessionsOn(sessions, day));
}

export function splitMinutes(total) {
  const n = Math.max(0, Math.round(Number(total) || 0));
  return { hours: Math.floor(n / 60), minutes: n % 60 };
}

// Split sessions into those on/after cutoffDay and monthly totals for the
// older ones, so detail can be trimmed without losing the history.
export function foldSessions(sessions, cutoffDay) {
  const kept = [];
  const byMonth = new Map();
  for (const s of sessions) {
    if (typeof s.date !== "string" || s.date >= cutoffDay) {
      kept.push(s);
      continue;
    }
    const month = monthKey(s.date);
    let row = byMonth.get(month);
    if (!row) byMonth.set(month, (row = { month, grown: 0, withered: 0, minutes: 0 }));
    if (s.result === "grown") {
      row.grown += 1;
      row.minutes += s.minutes || 0;
    } else {
      row.withered += 1;
    }
  }
  return { kept, folded: Array.from(byMonth.values()) };
}
