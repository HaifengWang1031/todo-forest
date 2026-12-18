// The undo stack and what applying an entry restores.
import test from "node:test";
import assert from "node:assert/strict";
import { UNDO_TTL_MS, applyUndo, createUndo } from "../src/core/undo.js";
import { preserveUndoSync } from "../src/habitica/sync-state.js";

const state = (extra = {}) => ({
  version: 3,
  settings: { mode: "manual", sound: true, lastMinutes: 25, lang: "zh", hideNotDue: false },
  active: null,
  pendingTodoId: null,
  todos: [{ id: "t1", text: "a" }],
  dailies: [],
  sessions: [],
  archive: [],
  streak: { current: 0, longest: 0, lastDay: null },
  totals: { trees: 0, withered: 0, minutes: 0 },
  ...extra,
});

test("an undo entry is offered for its time to live and then lapses", () => {
  const undo = createUndo();
  assert.equal(undo.current(0), null);
  undo.push(state(), "label", 1000);
  assert.equal(undo.current(1000).label, "label");
  assert.equal(undo.current(1000 + UNDO_TTL_MS).label, "label");
  assert.equal(undo.current(1000 + UNDO_TTL_MS + 1), null);
  assert.equal(undo.pop().label, "label");
  assert.equal(undo.current(1000), null, "popping takes the offer away");
  undo.push(state(), "again", 2000);
  undo.clear();
  assert.equal(undo.current(2000), null);
});

test("the snapshot is a copy: changing the state afterwards leaves it alone", () => {
  const undo = createUndo();
  const live = state();
  undo.push(live, "x", 0);
  live.todos.push({ id: "t2", text: "b" });
  const restored = applyUndo(undo.pop(), live);
  assert.deepEqual(restored.todos.map((t) => t.id), ["t1"]);
});

test("applying an entry restores the snapshot but keeps the timer's own fields", () => {
  const before = state({ active: { id: "s1", kind: "focus" }, sessions: [{ id: "s0" }] });
  const undo = createUndo();
  undo.push(before, "x", 0);
  const entry = undo.pop();
  const now = state({
    active: null,
    pendingTodoId: "t1",
    sessions: [{ id: "s0" }, { id: "s2" }],
    todos: [],
  });
  const restored = applyUndo(entry, now);
  assert.deepEqual(restored.todos, before.todos);
  assert.equal(restored.active, null, "a session that finished after the snapshot stays finished");
  assert.equal(restored.pendingTodoId, "t1");
  assert.deepEqual(
    restored.sessions.map((s) => s.id),
    ["s0", "s2"],
    "a session recorded after the snapshot is kept",
  );
});

test("applying an entry keeps the current sync bookkeeping", () => {
  const before = state({ habitica: { lastSyncAt: 1, lastError: null, blockedUntil: 0, timezoneOffset: 0, ignored: [] } });
  const undo = createUndo();
  undo.push(before, "x", 0);
  const now = state({
    habitica: { lastSyncAt: 9, lastError: { kind: "auth", status: 401, message: "m", at: 5 }, blockedUntil: 20, timezoneOffset: -480, ignored: ["task_1"] },
  });
  const restored = applyUndo(undo.pop(), now, preserveUndoSync);
  assert.deepEqual(restored.habitica, now.habitica);
});

test("applying an entry keeps the live task-level sync metadata, not the snapshot's stale copy", () => {
  const before = state({
    todos: [
      {
        id: "t1",
        text: "A",
        sub: [{ id: "s1", text: "s", done: false }],
        habitica: { id: "remote1", syncedAt: 1, snapshot: { text: "A", note: "", done: false, subs: [] } },
      },
      { id: "t_gone", text: "deleted", habitica: { id: "remote2", syncedAt: 1, snapshot: { text: "deleted", note: "", done: false, subs: [] } } },
    ],
    dailies: [
      {
        id: "d1",
        text: "Daily",
        habitica: { id: "remote3", syncedAt: 1, snapshot: { text: "Daily", note: "", startDate: "2026-12-17", doneDay: null, done: false } },
      },
    ],
    habitica: { lastSyncAt: 1, lastError: null, blockedUntil: 0, timezoneOffset: 0, ignored: [] },
  });
  const undo = createUndo();
  undo.push(before, "rename", 0);
  const now = state({
    todos: [
      {
        id: "t1",
        text: "B",
        sub: [{ id: "s1", text: "s", done: false, hid: "chk_9" }],
        habitica: { id: "remote1", syncedAt: 5, snapshot: { text: "B", note: "", done: false, subs: [{ id: "s1", hid: "chk_9", text: "s", done: false }] } },
      },
    ],
    dailies: [
      {
        id: "d1",
        text: "Daily changed",
        habitica: { id: "remote3", syncedAt: 6, snapshot: { text: "Daily changed", note: "", startDate: "2026-12-17", doneDay: null, done: false } },
      },
    ],
    habitica: { lastSyncAt: 9, lastError: null, blockedUntil: 0, timezoneOffset: -480, ignored: ["remote2"] },
  });
  const restored = applyUndo(undo.pop(), now, preserveUndoSync);
  assert.equal(restored.todos.find((t) => t.id === "t1").text, "A");
  assert.equal(restored.todos.find((t) => t.id === "t1").habitica.snapshot.text, "B");
  assert.equal(restored.todos.find((t) => t.id === "t1").sub[0].hid, "chk_9");
  assert.equal(restored.todos.find((t) => t.id === "t_gone").habitica.id, "remote2");
  assert.deepEqual(restored.habitica.ignored, [], "the restored task leaves the ignored list");
  assert.equal(restored.dailies[0].habitica.snapshot.text, "Daily changed");
  assert.equal(restored.habitica.lastSyncAt, 9);
});

test("without a preserve hook the generic undo restores the snapshot as-is", () => {
  const before = state({ habitica: { lastSyncAt: 1, lastError: null, blockedUntil: 0, timezoneOffset: 0, ignored: [] } });
  const now = state({ habitica: { lastSyncAt: 9, lastError: null, blockedUntil: 0, timezoneOffset: -480, ignored: ["task_1"] } });
  const undo = createUndo();
  undo.push(before, "x", 0);
  const restored = applyUndo(undo.pop(), now);
  assert.equal(restored.habitica.lastSyncAt, 1);
});

test("an unreadable snapshot restores nothing", () => {
  const now = state();
  assert.equal(applyUndo({ text: "{oops" }, now), null);
  assert.equal(applyUndo({ text: "null" }, now), null);
  assert.equal(applyUndo({ text: "42" }, now), null);
});

test("undoing a restore keeps the tombstones recorded before the restore", () => {
  const beforeRestore = state({
    todos: [],
    habitica: { lastSyncAt: 9, lastError: null, blockedUntil: 0, timezoneOffset: 0, ignored: ["remote2", "remote3"] },
  });
  const backup = state({
    todos: [
      {
        id: "t_gone",
        text: "deleted",
        habitica: { id: "remote2", syncedAt: 1, snapshot: { text: "deleted", note: "", done: false, subs: [] } },
      },
    ],
    habitica: { lastSyncAt: 1, lastError: null, blockedUntil: 0, timezoneOffset: 0, ignored: ["remote3"] },
  });
  const undo = createUndo();
  undo.push(beforeRestore, "restore", 0);
  const restored = applyUndo(undo.pop(), backup, preserveUndoSync);
  assert.deepEqual(restored.todos, []);
  assert.deepEqual(restored.habitica.ignored, ["remote2", "remote3"]);
});
