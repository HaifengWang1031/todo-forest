// The pure Record Yesterday's Activity rules: yesterday's due dailies, schedule
// matching, custom day start, and keeping unconfirmed days out of today.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve as resolveHook } from "./loader.mjs";

registerHooks({ resolve: resolveHook });
const { localDayAt, localDayToIso } = await import("../src/habitica/habitica-mapping.js");
const { normalizeDayStart } = await import("../src/habitica/sync-normalize.js");
const { RYA_CANDIDATE_LIMIT, cleanRyaState, cleanSyncState } = await import("../src/habitica/sync-state.js");
const {
  applyRyaHistory,
  applyRyaPendingState,
  remoteDailyDueOnDay,
  ryaBlocksDaily,
  ryaPlan,
} = await import("../src/habitica/habitica-rya.js");

const NOW = Date.UTC(2026, 11, 18, 10, 0, 0);
const TODAY = "2026-12-18";
const YESTERDAY = "2026-12-17";
const clone = (v) => structuredClone(v);
const iso = (day) => localDayToIso(day, 0);
const fullRepeat = { m: true, t: true, w: true, th: true, f: true, s: true, su: true };

const remoteDaily = (over = {}) => ({
  id: "d1",
  type: "daily",
  text: "Read",
  startDate: iso("2026-12-10"),
  frequency: "daily",
  everyX: 1,
  repeat: { ...fullRepeat },
  daysOfMonth: [],
  weeksOfMonth: [],
  yesterDaily: true,
  completed: false,
  ...over,
});

test("ryaPlan lists yesterday's due incomplete dailies and skips the rest", () => {
  const list = [
    remoteDaily({ id: "good", text: "  Read  " }),
    remoteDaily({ id: "done", completed: true }),
    remoteDaily({ id: "donefuture", completed: true, startDate: iso(TODAY) }),
    remoteDaily({ id: "doneoptout", completed: true, yesterDaily: false }),
    remoteDaily({ id: "doneodd", completed: true, everyX: 2 }),
    remoteDaily({ id: "donegroup", completed: true, group: { id: "g1" } }),
    remoteDaily({ id: "donetodo", completed: true, type: "todo" }),
    remoteDaily({ id: "grouped", group: { id: "g1" } }),
    remoteDaily({ id: "optout", yesterDaily: false }),
    remoteDaily({ id: "future", startDate: iso(TODAY) }),
    remoteDaily({ id: "todo", type: "todo" }),
    remoteDaily({ id: "odd", startDate: iso("2026-12-10"), everyX: 2 }),
    remoteDaily({ id: "even", startDate: iso("2026-12-11"), everyX: 2 }),
    remoteDaily({ id: "even", text: "duplicate" }),
    remoteDaily({ id: "fallback", _id: "fallback", text: "Snake id" }),
    null,
    {},
  ];
  const plan = ryaPlan(list, { now: NOW, timezoneOffset: 0, dayStart: 0 });
  assert.equal(plan.day, YESTERDAY);
  assert.deepEqual(
    plan.candidates.map((c) => [c.id, c.text]),
    [
      ["good", "Read"],
      ["even", "Read"],
      ["fallback", "Snake id"],
    ],
  );
  assert.deepEqual(plan.completedIds, ["done"]);
  assert.deepEqual(ryaPlan(null, { now: NOW }), { day: null, candidates: [], completedIds: [] });
  assert.deepEqual(ryaPlan([], { now: Number.NaN }), { day: null, candidates: [], completedIds: [] });
});

test("remoteDailyDueOnDay covers daily, weekly, monthly and yearly schedules", () => {
  const due = (over, day) => remoteDailyDueOnDay(remoteDaily(over), day, 0);
  assert.equal(due({ startDate: iso("2026-12-10") }, "2026-12-17"), true);
  assert.equal(due({ startDate: iso("2026-12-10"), everyX: 2 }, "2026-12-17"), false);
  assert.equal(due({ startDate: iso("2026-12-18") }, "2026-12-17"), false);
  assert.equal(due({ everyX: 0 }, "2026-12-17"), false);
  assert.equal(due({ everyX: 10000 }, "2026-12-17"), false);
  assert.equal(due({ frequency: "weird" }, "2026-12-17"), false);
  assert.equal(due({ startDate: "not-a-date" }, "2026-12-17"), false);
  assert.equal(remoteDailyDueOnDay(remoteDaily(), "bad-day", 0), false);
  assert.equal(remoteDailyDueOnDay(null, "2026-12-17", 0), false);

  const weekly = {
    frequency: "weekly",
    startDate: iso("2026-12-07"),
    everyX: 2,
    repeat: { m: true, t: false, w: false, th: false, f: false, s: false, su: true },
  };
  assert.equal(due(weekly, "2026-12-13"), true);
  assert.equal(due(weekly, "2026-12-14"), false, "second week is skipped");
  assert.equal(due(weekly, "2026-12-21"), true);
  assert.equal(due({ ...weekly, repeat: {} }, "2026-12-07"), false);
  assert.equal(due({ ...weekly, repeat: null }, "2026-12-07"), false);

  const byWeek = {
    frequency: "monthly",
    startDate: iso("2026-10-05"),
    everyX: 2,
    weeksOfMonth: [0],
    repeat: { m: true, t: false, w: false, th: false, f: false, s: false, su: false },
  };
  assert.equal(due(byWeek, "2026-12-07"), true, "first Monday, two months later");
  assert.equal(due(byWeek, "2026-12-14"), false, "second week");
  assert.equal(due(byWeek, "2026-12-08"), false, "inactive weekday");
  assert.equal(due(byWeek, "2026-11-02"), false, "odd month");
  assert.equal(due({ ...byWeek, repeat: {} }, "2026-12-07"), false);
  assert.equal(due({ ...byWeek, weeksOfMonth: "nope" }, "2026-12-07"), false, "malformed weeks are rejected");
  assert.equal(due({ ...byWeek, weeksOfMonth: [9] }, "2026-12-07"), false, "invalid week indexes never fall through");

  const byDay = {
    frequency: "monthly",
    startDate: iso("2026-10-15"),
    everyX: 2,
    daysOfMonth: [1, 15, 31],
  };
  assert.equal(due(byDay, "2026-12-15"), true);
  assert.equal(due(byDay, "2026-11-15"), false);
  assert.equal(due({ ...byDay, daysOfMonth: "nope" }, "2026-12-15"), false);
  assert.equal(due({ ...byDay, daysOfMonth: [0, 99] }, "2026-12-15"), false, "invalid days never fall through");
  assert.equal(due({ ...byDay, daysOfMonth: ["x"] }, "2026-12-15"), false);
  assert.equal(due({ ...byDay, daysOfMonth: [0, 15] }, "2026-12-15"), true, "valid days still match");
  assert.equal(due({ ...byDay, everyX: 1 }, "2027-02-28"), true, "day 31 clamps to month end");
  assert.equal(due({ ...byDay, everyX: 1 }, "2027-02-27"), false);
  assert.equal(due({ ...byDay, everyX: 1, daysOfMonth: [15] }, "2027-02-28"), false);

  const fallback = { frequency: "monthly", startDate: iso("2026-12-31"), everyX: 1 };
  assert.equal(due(fallback, "2027-02-28"), true);
  assert.equal(due(fallback, "2027-02-27"), false);

  const yearly = { frequency: "yearly", startDate: iso("2026-06-15"), everyX: 2 };
  assert.equal(due(yearly, "2027-06-15"), false);
  assert.equal(due(yearly, "2028-06-15"), true);
  assert.equal(due(yearly, "2028-06-16"), false);
  assert.equal(due({ ...yearly, startDate: iso("2028-06-15") }, "2028-06-15"), true);
  assert.equal(due({ ...yearly, startDate: iso("2027-06-15"), everyX: 1 }, "2026-06-15"), false);
});

test("custom day start shifts both today and yesterday before the rollover hour", () => {
  assert.equal(localDayAt(Date.UTC(2026, 11, 18, 20, 0), -480, 4), "2026-12-19");
  assert.equal(localDayAt(Date.UTC(2026, 11, 18, 19, 0), -480, 4), "2026-12-18");
  assert.equal(localDayAt(Date.UTC(2026, 11, 18, 15, 59), -480, 4.5), "2026-12-18");
  assert.equal(localDayAt(Date.UTC(2026, 11, 18, 20, 45), -480, 4.5), "2026-12-18", "Habitica compares whole hours");
  assert.equal(localDayAt(Date.UTC(2026, 11, 18, 21, 0), -480, 4.5), "2026-12-19");
  assert.equal(localDayAt(Date.UTC(2026, 11, 18, 23, 0), 0, 24), "2026-12-17");
  assert.equal(normalizeDayStart(5), 5);
  assert.equal(normalizeDayStart(4.5), 4.5);
  assert.equal(normalizeDayStart("6"), 6);
  for (const bad of [null, undefined, "", true, "x", -1, 25, Number.NaN]) {
    assert.equal(normalizeDayStart(bad), 0);
  }

  const list = [remoteDaily({ startDate: iso("2026-12-16"), frequency: "daily", everyX: 2 })];
  const now = Date.UTC(2026, 11, 18, 19, 0); // 03:00 on the 19th at UTC+8
  const withoutDayStart = ryaPlan(list, { now, timezoneOffset: -480, dayStart: 0 });
  assert.equal(withoutDayStart.day, "2026-12-18");
  assert.deepEqual(withoutDayStart.candidates.map((c) => c.id), ["d1"]);
  const withDayStart = ryaPlan(list, { now, timezoneOffset: -480, dayStart: 4 });
  assert.equal(withDayStart.day, YESTERDAY);
  assert.equal(withDayStart.candidates.length, 0);
});

const linkedDaily = (id, remoteId, over = {}) => ({
  id,
  text: "Local " + id,
  note: "",
  startDate: YESTERDAY,
  paused: false,
  repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 17 },
  doneDays: [YESTERDAY, TODAY],
  sub: [],
  subDoneDay: null,
  subDoneIds: [],
  habitica: {
    id: remoteId,
    syncedAt: 1,
    snapshot: {
      text: "Local " + id,
      note: "",
      startDate: YESTERDAY,
      repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 17 },
      doneDay: TODAY,
      done: true,
    },
  },
  ...over,
});

test("applyRyaPendingState cleans today's pollution and aligns the pending day", () => {
  const state = {
    dailies: [
      linkedDaily("d1", "r1"),
      linkedDaily("d2", "r2"),
      linkedDaily("d3", "missing"),
      linkedDaily("d4", null, { habitica: undefined }),
      linkedDaily("d5", "rg", {}),
      linkedDaily("d6", "r6", { habitica: { id: "r6", syncedAt: 1, snapshot: null } }),
      linkedDaily("d7", "r7"),
      linkedDaily("d8", "r8"),
      linkedDaily("d9", "r9"),
    ],
  };
  const remote = new Map([
    ["r1", remoteDaily({ id: "r1", completed: false })],
    ["r2", remoteDaily({ id: "r2", completed: true })],
    ["rg", remoteDaily({ id: "rg", completed: false, group: { id: "g1" } })],
    ["r6", remoteDaily({ id: "r6", completed: false })],
    ["r7", remoteDaily({ id: "r7", completed: true, yesterDaily: false })],
    ["r8", remoteDaily({ id: "r8", completed: true, startDate: iso(TODAY) })],
    ["r9", remoteDaily({ id: "r9", completed: true, everyX: 2 })],
  ]);
  const before = clone(state.dailies);
  applyRyaPendingState(state, { day: YESTERDAY, today: TODAY, remoteById: remote });
  assert.deepEqual(state.dailies[0].doneDays, []);
  assert.equal(state.dailies[0].habitica.snapshot.doneDay, YESTERDAY);
  assert.equal(state.dailies[0].habitica.snapshot.done, false);
  assert.equal(state.dailies[0].habitica.snapshot.text, "Local d1");
  assert.deepEqual(state.dailies[1].doneDays, [YESTERDAY]);
  assert.equal(state.dailies[1].habitica.snapshot.done, true);
  assert.deepEqual(state.dailies[2], before[2], "a remote-missing daily is left alone");
  assert.deepEqual(state.dailies[3], before[3], "an unlinked daily is left alone");
  assert.deepEqual(state.dailies[4], before[4], "a group task is left alone");
  assert.deepEqual(state.dailies[5].doneDays, []);
  assert.equal(state.dailies[5].habitica.snapshot, null);
  for (const i of [6, 7, 8]) {
    assert.deepEqual(state.dailies[i].doneDays, [], "an ineligible task never records the pending day");
    assert.equal(state.dailies[i].habitica.snapshot.doneDay, YESTERDAY);
    assert.equal(state.dailies[i].habitica.snapshot.done, false);
  }
  const unchanged = clone(state);
  applyRyaPendingState(state, { day: "bad", today: TODAY, remoteById: remote });
  applyRyaPendingState(state, { day: YESTERDAY, today: TODAY, remoteById: null });
  assert.deepEqual(state, unchanged);
});

test("applyRyaHistory adds the confirmed pending day without touching snapshots", () => {
  const state = {
    dailies: [
      linkedDaily("d1", "r1", { doneDays: [YESTERDAY] }),
      linkedDaily("d2", "r2", { doneDays: [TODAY] }),
      linkedDaily("d3", null, { habitica: undefined, doneDays: [TODAY] }),
    ],
  };
  const snap = clone(state.dailies[1].habitica.snapshot);
  applyRyaHistory(state, YESTERDAY, new Set(["r1", "r2"]));
  assert.deepEqual(state.dailies[0].doneDays, [YESTERDAY]);
  assert.deepEqual(state.dailies[1].doneDays, [YESTERDAY, TODAY]);
  assert.deepEqual(state.dailies[1].habitica.snapshot, snap);
  assert.deepEqual(state.dailies[2].doneDays, [TODAY]);
  const unchanged = clone(state);
  applyRyaHistory(state, "bad", new Set(["r1"]));
  applyRyaHistory(state, YESTERDAY, new Set());
  applyRyaHistory(state, YESTERDAY, ["r1"]);
  assert.deepEqual(state, unchanged);
});

test("ryaBlocksDaily locks only linked dailies while confirmation is pending", () => {
  const linked = linkedDaily("d1", "r1");
  const local = linkedDaily("d2", null, { habitica: undefined });
  assert.equal(ryaBlocksDaily({ habitica: { rya: { needed: true } } }, linked), true);
  assert.equal(ryaBlocksDaily({ habitica: { rya: { needed: true } } }, linked, false), false);
  assert.equal(ryaBlocksDaily({ habitica: { rya: { needed: true } } }, local), false);
  assert.equal(ryaBlocksDaily({ habitica: { rya: { needed: false } } }, linked), false);
  assert.equal(ryaBlocksDaily({ habitica: {} }, linked), false);
  assert.equal(ryaBlocksDaily(null, linked), false);
});

test("cleanRyaState keeps only a valid pending record and cleanSyncState reads old states", () => {
  assert.equal(cleanRyaState(null), null);
  assert.equal(cleanRyaState({ needed: false, day: YESTERDAY }), null);
  assert.equal(cleanRyaState({ needed: true, day: "bad" }), null);
  const clean = cleanRyaState({
    needed: true,
    day: YESTERDAY,
    candidates: [
      { id: "r1", text: "  Read  " },
      { id: "r1", text: "dup" },
      { id: "bad id", text: "x" },
      { id: "r2", text: null },
      null,
    ],
  });
  assert.deepEqual(clean, {
    needed: true,
    day: YESTERDAY,
    candidates: [
      { id: "r1", text: "Read" },
      { id: "r2", text: "" },
    ],
  });
  const many = Array.from({ length: RYA_CANDIDATE_LIMIT + 5 }, (_, i) => ({ id: "id_" + i, text: "t" }));
  assert.equal(cleanRyaState({ needed: true, day: YESTERDAY, candidates: many }).candidates.length, RYA_CANDIDATE_LIMIT);
  assert.equal(cleanRyaState({ needed: true, day: YESTERDAY, candidates: "nope" }).candidates.length, 0);
  assert.equal(cleanSyncState({}).rya, null);
  assert.deepEqual(
    cleanSyncState({ rya: { needed: true, day: YESTERDAY, candidates: [{ id: "r1", text: "A" }] } }).rya,
    { needed: true, day: YESTERDAY, candidates: [{ id: "r1", text: "A" }] },
  );
});
