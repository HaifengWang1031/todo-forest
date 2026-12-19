// Mapping between local tasks and Habitica API shapes: timezone-aware start
// dates, repeat rules, snapshots, link sanitising and ignored tombstones.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve as resolveHook } from "./loader.mjs";

registerHooks({ resolve: resolveHook });
const { dailyCreatePayload, dailyLocalSnapshot, dailyRemoteSnapshot, isoToLocalDay, localDayAt, localDayToIso, remoteChecklistSnapshot, remoteScheduleSupported, remoteTaskId, scheduleFromLocal, scheduleFromRemote, schedulePatch, schedulesEqual, todoCreatePayload, todoLocalSnapshot, todoRemoteSnapshot } = await import("../src/habitica/habitica-mapping.js");
const { cleanRemoteId } = await import("../src/focus/text.js");
const { normalizeTimezoneOffset } = await import("../src/habitica/sync-normalize.js");
const { IGNORED_LIMIT, addIgnored, cleanDailySnapshot, cleanHabiticaLink, cleanIgnored, cleanLastError, cleanSyncState, cleanTodoSnapshot, clearTaskLink, defaultSyncState, mergeIgnored, rememberDeleted } = await import("../src/habitica/sync-state.js");

const USER_ID = "b0413351-405f-416f-8787-947ec1c85199";

test("timezone conversion maps a local day to the right instant in both directions", () => {
  assert.equal(normalizeTimezoneOffset(null), null);
  assert.equal(normalizeTimezoneOffset(undefined), null);
  assert.equal(normalizeTimezoneOffset(""), null);
  assert.equal(normalizeTimezoneOffset(true), null);
  assert.equal(normalizeTimezoneOffset("abc"), null);
  assert.equal(normalizeTimezoneOffset(9999), null);
  assert.equal(normalizeTimezoneOffset("-480"), -480);
  assert.equal(normalizeTimezoneOffset(300.4), 300);
  assert.equal(normalizeTimezoneOffset(0), 0);

  assert.equal(localDayToIso("2026-12-17", -480), "2026-12-16T16:00:00.000Z");
  assert.equal(localDayToIso("2026-12-17", 300), "2026-12-17T05:00:00.000Z");
  assert.equal(localDayToIso("2026-12-17", 0), "2026-12-17T00:00:00.000Z");
  assert.equal(localDayToIso("bad", 0), null);
  assert.equal(isoToLocalDay("2026-12-16T16:00:00.000Z", -480), "2026-12-17");
  assert.equal(isoToLocalDay("2026-12-17T05:00:00.000Z", 300), "2026-12-17");
  assert.equal(isoToLocalDay("2026-12-17T00:00:00.000Z", 0), "2026-12-17");
  assert.equal(isoToLocalDay("2026-12-17", 0), "2026-12-17");
  assert.equal(isoToLocalDay("", 0), null);
  assert.equal(isoToLocalDay("nope", 0), null);
  for (const tz of [-480, -330, 0, 300, 345]) {
    const iso = localDayToIso("2026-03-09", tz);
    assert.equal(isoToLocalDay(iso, tz), "2026-03-09", "round trip at " + tz);
  }
});

test("localDayAt reads the calendar day in the user's own timezone", () => {
  const instant = Date.UTC(2026, 11, 17, 17, 0, 0);
  assert.equal(localDayAt(instant, -480), "2026-12-18", "UTC+8 is already on the 18th");
  assert.equal(localDayAt(instant, 0), "2026-12-17", "UTC is still on the 17th");
  assert.equal(localDayAt(instant, 480), "2026-12-17", "UTC-8 is on the 17th");
  assert.equal(localDayAt(instant, "bad"), "2026-12-17", "an invalid offset falls back to UTC");
  assert.equal(localDayAt("nope", 0), null);
});

test("a multi-day or week-of-month monthly rule is marked unsupported", () => {
  assert.equal(remoteScheduleSupported({ frequency: "monthly", daysOfMonth: [1], weeksOfMonth: [] }), true);
  assert.equal(remoteScheduleSupported({ frequency: "monthly", daysOfMonth: [1, 15] }), false);
  assert.equal(remoteScheduleSupported({ frequency: "monthly", daysOfMonth: [1], weeksOfMonth: [0, 2] }), false);
  assert.equal(remoteScheduleSupported({ frequency: "weekly", daysOfMonth: [1, 15] }), true);
  assert.equal(remoteScheduleSupported(null), true);
});

test("id helpers accept Habitica's uuid shapes and reject anything else", () => {
  assert.equal(cleanRemoteId(USER_ID), USER_ID);
  assert.equal(cleanRemoteId("  task_1  "), "task_1");
  assert.equal(cleanRemoteId("bad id"), "");
  assert.equal(cleanRemoteId("a/b"), "");
  assert.equal(cleanRemoteId(""), "");
  assert.equal(cleanRemoteId(5), "");
  assert.equal(cleanRemoteId("x".repeat(65)), "");
  assert.equal(remoteTaskId({ id: "a", _id: "b" }), "a");
  assert.equal(remoteTaskId({ _id: "b" }), "b");
  assert.equal(remoteTaskId({ id: "bad id", _id: "b" }), "b");
  assert.equal(remoteTaskId(null), "");
});

test("repeat rules convert both ways, including every, weekdays and month day", () => {
  const weekly = {
    startDate: "2026-12-17",
    repeat: { freq: "weekly", every: 2, days: [true, false, true, false, false, false, false], monthDay: 17 },
  };
  const patch = schedulePatch(weekly, -480);
  assert.deepEqual(patch, {
    frequency: "weekly",
    everyX: 2,
    startDate: "2026-12-16T16:00:00.000Z",
    repeat: { m: true, t: false, w: true, th: false, f: false, s: false, su: false },
  });
  const remote = {
    frequency: "weekly",
    everyX: 2,
    startDate: "2026-12-16T16:00:00.000Z",
    repeat: { m: true, t: false, w: true, th: false, f: false, s: false, su: false },
  };
  assert.deepEqual(scheduleFromRemote(remote, -480), {
    startDate: "2026-12-17",
    repeat: { freq: "weekly", every: 2, days: [true, false, true, false, false, false, false], monthDay: 17 },
  });
  assert.equal(schedulesEqual(scheduleFromLocal({ ...weekly }), scheduleFromRemote(remote, -480)), true);

  const monthly = schedulePatch(
    { startDate: "2026-12-17", repeat: { freq: "monthly", every: 3, monthDay: 31, days: [true, true, true, true, true, true, true] } },
    0,
  );
  assert.deepEqual(monthly, {
    frequency: "monthly",
    everyX: 3,
    startDate: "2026-12-17T00:00:00.000Z",
    daysOfMonth: [31],
    weeksOfMonth: [],
  });
  const fromMonthly = scheduleFromRemote(
    { frequency: "monthly", everyX: 3, daysOfMonth: [31], startDate: "2026-12-17T00:00:00.000Z" },
    0,
  );
  assert.deepEqual(fromMonthly.repeat, { freq: "monthly", every: 3, days: [true, true, true, true, true, true, true], monthDay: 31 });

  const yearly = schedulePatch(
    { startDate: "2026-02-28", repeat: { freq: "yearly", every: 1, monthDay: 28, days: [true, true, true, true, true, true, true] } },
    0,
  );
  assert.deepEqual(yearly, { frequency: "yearly", everyX: 1, startDate: "2026-02-28T00:00:00.000Z" });

  const daily = schedulePatch(
    { startDate: "2026-12-17", repeat: { freq: "daily", every: 4, monthDay: 17, days: [true, true, true, true, true, true, true] } },
    0,
  );
  assert.deepEqual(daily, { frequency: "daily", everyX: 4, startDate: "2026-12-17T00:00:00.000Z" });

  // Habitica defaults: missing repeat days mean true; an unknown frequency is weekly.
  const missingDays = scheduleFromRemote({ frequency: "weekly", startDate: "2026-12-17T00:00:00.000Z", repeat: { m: false } }, 0);
  assert.deepEqual(missingDays.repeat.days, [false, true, true, true, true, true, true]);
  const unknownFreq = scheduleFromRemote({ frequency: "sometimes", startDate: "2026-12-17T00:00:00.000Z" }, 0);
  assert.equal(unknownFreq.repeat.freq, "weekly");
  const clampedEvery = scheduleFromRemote({ frequency: "daily", everyX: 500, startDate: "2026-12-17T00:00:00.000Z" }, 0);
  assert.equal(clampedEvery.repeat.every, 99);
  // A month day falls back to the start date when daysOfMonth is absent.
  const fallbackMonth = scheduleFromRemote({ frequency: "monthly", startDate: "2026-12-21T00:00:00.000Z" }, 0);
  assert.equal(fallbackMonth.repeat.monthDay, 21);
  assert.equal(schedulesEqual(weekly, null), false);
  assert.equal(schedulesEqual(weekly, { ...weekly, startDate: "2026-12-18" }), false);
  const allDays = [true, true, true, true, true, true, true];
  assert.equal(
    schedulesEqual(
      { startDate: "2026-12-17", repeat: { freq: "weekly", every: 1, days: allDays, monthDay: 1 } },
      { startDate: "2026-12-17", repeat: { freq: "weekly", every: 1, days: allDays, monthDay: 31 } },
    ),
    true,
    "a weekly rule ignores the month day",
  );
  assert.equal(
    schedulesEqual(
      { startDate: "2026-12-17", repeat: { freq: "monthly", every: 1, days: allDays, monthDay: 5 } },
      { startDate: "2026-12-17", repeat: { freq: "monthly", every: 1, days: [false, false, false, false, false, false, false], monthDay: 5 } },
    ),
    true,
    "a monthly rule ignores the weekdays",
  );
  assert.equal(
    schedulesEqual(
      { startDate: "2026-12-17", repeat: { freq: "monthly", every: 1, days: allDays, monthDay: 5 } },
      { startDate: "2026-12-17", repeat: { freq: "monthly", every: 1, days: allDays, monthDay: 6 } },
    ),
    false,
  );
});

test("snapshots record only synced fields and sanitise stored copies", () => {
  const todo = {
    text: "  写   周报 ",
    note: "  备注 ",
    done: true,
    sub: [
      { id: "s1", hid: "chk_1", text: " 子项 ", done: true },
      { id: "s2", text: "no hid", done: false },
      { id: "s3", hid: "bad hid!", text: "bad hid", done: false },
    ],
  };
  const local = todoLocalSnapshot(todo);
  assert.deepEqual(local, {
    text: "写 周报",
    note: "备注",
    done: true,
    subs: [
      { id: "s1", hid: "chk_1", text: "子项", done: true },
      { id: "s2", hid: "", text: "no hid", done: false },
      { id: "s3", hid: "", text: "bad hid", done: false },
    ],
  });
  const remote = {
    text: "Remote",
    notes: " notes ",
    completed: true,
    checklist: [
      { id: "chk_1", text: " one ", completed: true },
      { id: "chk_2", text: "two", completed: false },
      { id: "bad id", text: "skip", completed: false },
      { id: "chk_3", text: "", completed: false },
    ],
  };
  assert.deepEqual(todoRemoteSnapshot(remote), {
    text: "Remote",
    note: "notes",
    done: true,
    subs: [
      { hid: "chk_1", text: "one", done: true },
      { hid: "chk_2", text: "two", done: false },
    ],
  });
  const many = { checklist: Array.from({ length: 25 }, (_, i) => ({ id: "c" + i, text: "t" + i, completed: false })) };
  assert.equal(remoteChecklistSnapshot(many).length, 20);

  const stored = cleanTodoSnapshot({
    text: " T ",
    note: " N ",
    done: 1,
    subs: [
      { id: "s1", hid: "chk_1", text: " a ", done: true },
      { hid: "missing-text", text: "", done: true },
      { id: "s2", hid: "bad id", text: "drop", done: true },
    ],
  });
  assert.deepEqual(stored, {
    text: "T",
    note: "N",
    done: false,
    subs: [{ id: "s1", hid: "chk_1", text: "a", done: true }],
  });
  for (const bad of [null, [], {}, { text: "  " }, "x"]) assert.equal(cleanTodoSnapshot(bad), null);

  const dailySnap = cleanDailySnapshot({
    text: " Read ",
    note: "n",
    startDate: "2026-12-17",
    repeat: { freq: "weekly", every: 2, days: [true, false, true, false, false, false, false], monthDay: 1 },
    doneDay: "2026-12-18",
    done: true,
  });
  assert.deepEqual(dailySnap, {
    text: "Read",
    note: "n",
    startDate: "2026-12-17",
    repeat: { freq: "weekly", every: 2, days: [true, false, true, false, false, false, false], monthDay: 1 },
    doneDay: "2026-12-18",
    done: true,
  });
  assert.equal(cleanDailySnapshot({ ...dailySnap, startDate: "bad" }), null);
  assert.equal(cleanDailySnapshot({ ...dailySnap, text: "" }), null);
  assert.equal(cleanDailySnapshot({ ...dailySnap, doneDay: null, done: true }).done, false);
  assert.equal(cleanDailySnapshot(null), null);

  const daily = {
    text: "Read",
    note: "",
    startDate: "2026-12-17",
    repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 17 },
    doneDays: ["2026-12-18", "2026-12-17"],
  };
  const dailyLocal = dailyLocalSnapshot(daily, "2026-12-18");
  assert.equal(dailyLocal.done, true);
  assert.equal(dailyLocal.doneDay, "2026-12-18");
  const dailyRemote = dailyRemoteSnapshot(
    { text: "Read", notes: "", frequency: "daily", everyX: 1, startDate: "2026-12-17T00:00:00.000Z", completed: true },
    0,
    "2026-12-18",
  );
  assert.equal(dailyRemote.done, true);
  assert.equal(dailyRemote.startDate, "2026-12-17");
});

test("stored links and sync bookkeeping are sanitised, bounded and forgettable", () => {
  const link = cleanHabiticaLink(
    {
      id: USER_ID,
      syncedAt: 123,
      snapshot: { text: "T", note: "", done: false, subs: [] },
    },
    "todo",
  );
  assert.deepEqual(link, {
    id: USER_ID,
    syncedAt: 123,
    snapshot: { text: "T", note: "", done: false, subs: [] },
  });
  assert.equal(cleanHabiticaLink({ id: "bad id", snapshot: link.snapshot }, "todo"), null);
  assert.equal(cleanHabiticaLink({ id: USER_ID, snapshot: {} }, "todo"), null);
  assert.equal(cleanHabiticaLink({ id: USER_ID, snapshot: { text: "T", doneDay: "bad" } }, "daily"), null);
  assert.equal(cleanHabiticaLink(null, "todo"), null);
  assert.equal(cleanHabiticaLink({ id: USER_ID, syncedAt: -5, snapshot: link.snapshot }, "todo").syncedAt, 0);

  assert.deepEqual(defaultSyncState(), {
    lastSyncAt: 0,
    lastError: null,
    blockedUntil: 0,
    timezoneOffset: null,
    ignored: [],
    rya: null,
  });
  const meta = cleanSyncState({
    lastSyncAt: "1000",
    blockedUntil: 9000,
    timezoneOffset: "-480",
    lastError: { kind: "rate-limit", status: 429, message: "  slow  down ", at: 50, extra: "drop" },
    ignored: [USER_ID, "bad id", USER_ID, "task_2"],
    whatever: true,
  });
  assert.deepEqual(meta, {
    lastSyncAt: 1000,
    lastError: { kind: "rate-limit", status: 429, message: "slow down", at: 50 },
    blockedUntil: 9000,
    timezoneOffset: -480,
    ignored: [USER_ID, "task_2"],
    rya: null,
  });
  assert.deepEqual(cleanSyncState(null), defaultSyncState());
  assert.equal(cleanLastError({ kind: "Bad Kind", message: "x" }), null);
  assert.equal(cleanLastError({ kind: "ok", status: 5000, at: -1, message: "m" }).status, 0);
  assert.equal(cleanLastError({ kind: "ok", status: 5000, at: -1, message: "m" }).at, 0);
  assert.equal(cleanLastError("x"), null);

  const many = Array.from({ length: IGNORED_LIMIT + 10 }, (_, i) => "id_" + i);
  const bounded = cleanIgnored(many);
  assert.equal(bounded.length, IGNORED_LIMIT);
  assert.equal(bounded[0], "id_10");
  assert.equal(bounded[bounded.length - 1], "id_" + (IGNORED_LIMIT + 9));

  const state = { habitica: defaultSyncState() };
  addIgnored(state, "task_1");
  addIgnored(state, "task_1");
  addIgnored(state, "bad id");
  addIgnored(state, "task_2");
  assert.deepEqual(state.habitica.ignored, ["task_1", "task_2"]);
  rememberDeleted(state, { habitica: { id: "task_3" } });
  rememberDeleted(state, { habitica: { id: "bad id" } });
  rememberDeleted(state, {});
  assert.deepEqual(state.habitica.ignored, ["task_1", "task_2", "task_3"]);
  const rawState = {};
  addIgnored(rawState, "task_9");
  assert.deepEqual(rawState.habitica.ignored, ["task_9"]);

  const task = {
    habitica: { id: "task_1" },
    sub: [{ id: "s1", hid: "chk_1", text: "a", done: false }, { id: "s2", text: "b", done: false }],
  };
  clearTaskLink(task);
  assert.equal("habitica" in task, false);
  assert.equal("hid" in task.sub[0], false);
  assert.equal(task.sub[0].text, "a");
  assert.equal("hid" in task.sub[1], false);

  // Undo merges tombstones from before and after a change, drops restored ids
  // and keeps the bounded order.
  assert.deepEqual(mergeIgnored(["remote2", "remote3"], ["remote1", "remote2"], new Set(["remote1"])), ["remote2", "remote3"]);
  const capped = mergeIgnored(
    Array.from({ length: IGNORED_LIMIT }, (_, i) => "live_" + i),
    ["snap_old"],
    new Set(),
  );
  assert.equal(capped.length, IGNORED_LIMIT);
  assert.equal(capped[0], "live_0");
  assert.equal(capped[capped.length - 1], "live_" + (IGNORED_LIMIT - 1));
});

test("create payloads carry text, notes, checklist and the repeat rule", () => {
  const payload = todoCreatePayload({
    text: " 写 ",
    note: " 备注 ",
    sub: [{ text: " a ", done: true }, { text: "", done: false }, { text: "b", done: false }],
  });
  assert.deepEqual(payload, {
    type: "todo",
    text: "写",
    notes: "备注",
    checklist: [{ text: "a", completed: true }, { text: "b", completed: false }],
  });
  const dailyPayload = dailyCreatePayload(
    {
      text: "Read",
      note: "",
      startDate: "2026-12-17",
      repeat: { freq: "weekly", every: 1, days: [true, false, true, false, false, false, false], monthDay: 17 },
    },
    -480,
  );
  assert.deepEqual(dailyPayload, {
    type: "daily",
    text: "Read",
    notes: "",
    frequency: "weekly",
    everyX: 1,
    startDate: "2026-12-16T16:00:00.000Z",
    repeat: { m: true, t: false, w: true, th: false, f: false, s: false, su: false },
  });
});
