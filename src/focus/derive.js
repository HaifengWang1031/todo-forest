// Derived values the views need on every render, cached so a repaint does not
// recompute them: what each daily looks like on one day, and the sessions
// grouped by day. Both caches are keyed on object identity, so the actions
// must replace arrays rather than edit them in place — the helpers in
// recurrence.js and store.js already do.

import {
  dailyDoneOnDay,
  dailyDueOnDay,
  dailyScheduleSpec,
  dailySignature,
  dailyStreakOnDay,
  dailySubDoneOnDay,
} from "./recurrence.js";
import { groupByDay } from "./stats.js";

export function createDailyCache() {
  const byId = new Map();
  return {
    // { daily, due, done, streak, paused, spec, subDone } for one local day.
    row(daily, day) {
      // dailySignature is the single key covering the schedule, the day and
      // the done-day list; sub-item fields are checked by identity.
      const sig = dailySignature(daily, day);
      const hit = byId.get(daily.id);
      if (
        hit &&
        hit.daily === daily &&
        hit.sig === sig &&
        hit.sub === daily.sub &&
        hit.subDoneIds === daily.subDoneIds &&
        hit.subDoneDay === daily.subDoneDay
      ) {
        return hit.value;
      }
      const value = {
        daily,
        due: dailyDueOnDay(daily, day),
        done: dailyDoneOnDay(daily, day),
        streak: dailyStreakOnDay(daily, day),
        paused: daily.paused === true,
        spec: dailyScheduleSpec(daily),
        subDone: dailySubDoneOnDay(daily, day),
      };
      byId.set(daily.id, {
        daily,
        sig,
        sub: daily.sub,
        subDoneIds: daily.subDoneIds,
        subDoneDay: daily.subDoneDay,
        value,
      });
      return value;
    },
    // Drop entries for dailies that are gone.
    sync(dailies) {
      if (byId.size <= dailies.length) return;
      const ids = new Set(dailies.map((d) => d.id));
      for (const id of byId.keys()) if (!ids.has(id)) byId.delete(id);
    },
    get size() {
      return byId.size;
    },
    clear() {
      byId.clear();
    },
  };
}

export function createSessionIndex() {
  let ref = null;
  let len = -1;
  let map = new Map();
  return {
    // day -> that day's focus sessions, oldest first. Rebuilt only when the
    // list is replaced or grows.
    get(sessions) {
      if (ref !== sessions || len !== sessions.length) {
        ref = sessions;
        len = sessions.length;
        map = groupByDay(sessions);
      }
      return map;
    },
  };
}

// A paused daily stays visible even when the rest of today's non-due ones are
// hidden: it is the only way back to the pause switch.
export function dailyVisible(row, hideNotDue) {
  return row.due || row.paused || !hideNotDue;
}
