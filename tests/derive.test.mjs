// The render caches: a daily's row for one day, and sessions by day.
import test from "node:test";
import assert from "node:assert/strict";
import { createDailyCache, createSessionIndex, dailyVisible } from "../src/focus/derive.js";
import { normalizeRepeat, toggleDailyDay } from "../src/focus/recurrence.js";

const rep = (freq, extra = {}) => normalizeRepeat({ freq, ...extra });
const daily = (extra = {}) => ({
  id: "d1",
  text: "read",
  startDate: "2026-12-14",
  paused: false,
  repeat: rep("daily"),
  doneDays: [],
  sub: [],
  subDoneDay: null,
  subDoneIds: [],
  ...extra,
});
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();

test("a daily's row is computed once and reused until something it depends on changes", () => {
  const cache = createDailyCache();
  const d = daily();
  const first = cache.row(d, "2026-12-17");
  assert.equal(first.due, true);
  assert.equal(first.done, false);
  assert.equal(first.streak, 0);
  assert.equal(cache.row(d, "2026-12-17"), first, "same inputs, same row object");

  // A new doneDays array (as toggleDailyDay returns) is a new row.
  d.doneDays = toggleDailyDay(d.doneDays, at(2026, 12, 17));
  const second = cache.row(d, "2026-12-17");
  assert.notEqual(second, first);
  assert.equal(second.done, true);
  assert.equal(second.streak, 1);

  // A new day is a new row.
  const nextDay = cache.row(d, "2026-12-18");
  assert.equal(nextDay.done, false);
  assert.equal(nextDay.streak, 1, "yesterday's tick still counts");

  // A schedule or pause changed in place is picked up through the key.
  d.repeat = rep("weekly", { days: [false, false, false, false, false, false, false] });
  const none = cache.row(d, "2026-12-18");
  assert.notEqual(none, nextDay);
  assert.equal(none.due, false);
  assert.equal(none.spec.kind, "none");
  d.paused = true;
  assert.equal(cache.row(d, "2026-12-18").paused, true);

  // Sub-item ticks are per day and are part of the row.
  const e = daily({ sub: [{ id: "s1", text: "a", done: false }], subDoneDay: "2026-12-17", subDoneIds: ["s1"] });
  assert.deepEqual(cache.row(e, "2026-12-17").subDone, ["s1"]);
  assert.deepEqual(cache.row(e, "2026-12-18").subDone, []);
});

test("the cache drops rows for dailies that are gone", () => {
  const cache = createDailyCache();
  const a = daily({ id: "a" });
  const b = daily({ id: "b" });
  cache.row(a, "2026-12-17");
  cache.row(b, "2026-12-17");
  assert.equal(cache.size, 2);
  cache.sync([a]);
  assert.equal(cache.size, 1);
  cache.sync([a, b]);
  assert.equal(cache.size, 1, "sync only prunes");
  cache.clear();
  assert.equal(cache.size, 0);
});

test("the session index is rebuilt only when the list is replaced or grows", () => {
  const index = createSessionIndex();
  const sessions = [{ id: "s1", kind: "focus", date: "2026-12-17", endedAt: 2, result: "grown", minutes: 25 }];
  const first = index.get(sessions);
  assert.equal(index.get(sessions), first);
  sessions.push({ id: "s2", kind: "focus", date: "2026-12-17", endedAt: 1, result: "grown", minutes: 25 });
  const second = index.get(sessions);
  assert.notEqual(second, first);
  assert.deepEqual(
    second.get("2026-12-17").map((s) => s.id),
    ["s2", "s1"],
    "oldest first",
  );
  assert.equal(index.get([]).size, 0);
});

test("a paused daily stays visible when the rest of today's non-due ones are hidden", () => {
  assert.equal(dailyVisible({ due: true, paused: false }, true), true);
  assert.equal(dailyVisible({ due: false, paused: false }, true), false);
  assert.equal(dailyVisible({ due: false, paused: true }, true), true);
  assert.equal(dailyVisible({ due: false, paused: false }, false), true);
});
