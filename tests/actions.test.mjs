// Direct unit tests for the action layer and small helpers: todo and daily
// actions, data tools, Habitica connection actions and the shared form reset.
// Each action runs against a real state shape with a small fake panel, so the
// branches that the end-to-end panel tests do not reach are covered here.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { flush, makeCx, resetMock, tempHome } from "./helpers.mjs";
import { createStrings } from "../src/strings/strings.js";

const L = createStrings("zh");
const todos = await import("../src/tasks/todos.js");
const dailies = await import("../src/tasks/dailies.js");
const dataTools = await import("../src/actions/data-tools.js");
const habiticaActions = await import("../src/habitica/habitica-actions.js");
const speciesActions = await import("../src/actions/species.js");
const PATH = "user_12345678";
const TOKEN = "secret_token_abc";

const textInput = (initial = "") => {
  let value = initial;
  return {
    focused: false,
    blurred: false,
    value: () => value,
    set_value: (next) => {
      value = String(next);
    },
    focus() {
      this.focused = true;
    },
    blur() {
      this.blurred = true;
    },
  };
};

const state = () => ({
  version: 3,
  settings: {
    mode: "manual",
    sound: true,
    lastMinutes: 25,
    lang: "zh",
    hideNotDue: false,
    syncPeriodHours: 24,
  },
  active: null,
  pendingTodoId: null,
  todos: [],
  dailies: [],
  sessions: [],
  archive: [],
  streak: { current: 0, longest: 0, lastDay: null },
  totals: { trees: 0, withered: 0, minutes: 0 },
  habitica: { lastSyncAt: 0, lastError: null, blockedUntil: 0, timezoneOffset: null, ignored: [] },
});

const todo = (over = {}) => ({
  id: "t1",
  text: "写周报",
  note: "",
  sub: [],
  done: false,
  createdAt: 1,
  doneAt: null,
  ...over,
});

const daily = (over = {}) => {
  const today = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const day = today.getFullYear() + "-" + p(today.getMonth() + 1) + "-" + p(today.getDate());
  return {
    id: "d1",
    text: "阅读",
    note: "",
    createdAt: 1,
    startDate: day,
    paused: false,
    repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: Number(day.slice(8, 10)) },
    doneDays: [],
    sub: [],
    subDoneDay: null,
    subDoneIds: [],
    ...over,
  };
};

const app = (over = {}) => {
  const a = {
    loading: false,
    minutes: 25,
    cx: undefined,
    input: textInput(),
    dailyInput: textInput(),
    habiticaUserInput: textInput(PATH),
    habiticaTokenInput: textInput(TOKEN),
    inputs: new Map(),
    ui: {
      doneCard: null,
      confirmGiveUp: false,
      expanded: {},
      renaming: null,
      editor: null,
      showDoneList: false,
      expandedDay: null,
      settings: {
        showSettings: false,
        confirmClear: false,
        confirmRestore: false,
        restoreMissing: false,
        restoreError: null,
        restoreSkipped: 0,
        restoreSkippedFuture: 0,
        backupDone: false,
        backupError: null,
      },
      habitica: {
        connecting: false,
        editingHabitica: false,
        habiticaFocus: null,
        confirmDisconnect: false,
        habiticaFormError: null,
      },
    },
    state: state(),
    commitCount: 0,
    mutateCount: 0,
    undoLabels: [],
    undoEntries: [],
    adopted: [],
    expiryCount: 0,
    applied: [],
    started: [],
    habiticaController: {
      habitica: { status: "missing", client: null },
      sync: { running: false, disconnecting: false, closed: false },
      apply(value, opts) {
        a.applied.push({ value, opts });
      },
      start(c) {
        a.started.push(c);
      },
      beginDisconnect: () => true,
      endDisconnect() {},
      waitForPass: async () => {},
      clear() {},
      async load() {},
    },
  };
  for (const [k, v] of Object.entries(over)) {
    if (k === "ui") {
      const { settings, habitica, ...rest } = v;
      Object.assign(a.ui, rest);
      if (settings) Object.assign(a.ui.settings, settings);
      if (habitica) Object.assign(a.ui.habitica, habitica);
    } else if (k === "state") a.state = v;
    else a[k] = v;
  }
  a.strings = () => L;
  a.todoById = (id) => a.state.todos.find((t) => t.id === id) ?? null;
  a.dailyById = (id) => a.state.dailies.find((d) => d.id === id) ?? null;
  a.dailyRows = () => a.state.dailies.map((d) => ({ daily: d, due: true, paused: d.paused === true }));
  a.commit = () => {
    a.commitCount += 1;
  };
  a.mutate = (label, change) => {
    a.mutateCount += 1;
    a.undoLabels.push(label);
    change();
    a.commit();
  };
  a.scheduleUndoExpiry = () => {
    a.expiryCount += 1;
  };
  a.undo = {
    push: (st, label) => {
      a.undoEntries.push({ st, label });
    },
  };
  a.adoptState = (next) => {
    a.adopted.push(next);
    a.state = next;
  };
  return a;
};

// ---- todos ------------------------------------------------------------------

test("todos: add handles loading, empty input and a valid entry", () => {
  const a = app();
  a.loading = true;
  todos.addTodo(a);
  assert.equal(a.state.todos.length, 0);
  a.loading = false;
  a.input.set_value("   ");
  todos.addTodo(a);
  assert.equal(a.state.todos.length, 0);
  assert.equal(a.input.focused, true);
  a.input.set_value("  写周报  ");
  todos.addTodo(a);
  assert.equal(a.state.todos.length, 1);
  assert.equal(a.state.todos[0].text, "写周报");
  assert.equal(a.input.value(), "");
  assert.equal(a.input.focused, true);
  assert.equal(a.commitCount, 1);
});

test("todos: toggle, complete, pending request, dismiss and start focus", () => {
  const a = app();
  a.loading = true;
  todos.completeTodo(a, "t1");
  todos.completePending(a);
  a.loading = false;
  todos.toggleTodo(a, "missing");
  todos.completeTodo(a, "missing");
  assert.equal(a.commitCount, 1, "completing a missing todo still commits a cleared pending state");

  const t = todo();
  a.state.todos = [t];
  a.state.pendingTodoId = "t1";
  todos.toggleTodo(a, "t1");
  assert.equal(t.done, true);
  assert.ok(t.doneAt);
  assert.equal(a.state.pendingTodoId, null);
  todos.toggleTodo(a, "t1");
  assert.equal(t.done, false);
  assert.equal(t.doneAt, null);

  t.done = true;
  todos.completeTodo(a, "t1");
  assert.equal(t.done, true);
  assert.equal(a.state.pendingTodoId, null);

  todos.dismissPending(a);
  assert.equal(a.state.pendingTodoId, null);

  todos.startFocusOn(a, "missing");
  todos.startFocusOn(a, "t1");
  assert.equal(a.state.active.kind, "focus");
  assert.equal(a.state.active.todoId, "t1");

  a.state.active = null;
  a.state.pendingTodoId = "t1";
  t.done = false;
  todos.completePending(a);
  assert.equal(t.done, true);
  assert.equal(a.state.pendingTodoId, null);
});

test("todos: reorder, rename, note, sub-items and delete", () => {
  const a = app();
  a.state.todos = [todo({ id: "a", text: "A" }), todo({ id: "b", text: "B" }), todo({ id: "c", text: "C", done: true })];
  todos.moveTodo(a, "missing", 1);
  todos.moveTodo(a, "a", -1);
  todos.moveTodo(a, "a", 1);
  assert.deepEqual(a.state.todos.map((t) => t.id), ["b", "a", "c"]);

  todos.renameTodo(a, "missing", "X");
  todos.renameTodo(a, "a", "   ");
  todos.renameTodo(a, "a", "A");
  todos.renameTodo(a, "a", "  RENAMED ");
  assert.equal(a.todoById("a").text, "RENAMED");

  todos.setTodoNote(a, "missing", "n");
  todos.setTodoNote(a, "a", "");
  todos.setTodoNote(a, "a", "  note  ");
  assert.equal(a.todoById("a").note, "note");

  todos.addTodoSub(a, "missing", "x");
  todos.addTodoSub(a, "a", "  ");
  const full = todo({ id: "full", sub: Array.from({ length: 20 }, (_, i) => ({ id: "s" + i, text: "x", done: false })) });
  a.state.todos.push(full);
  todos.addTodoSub(a, "full", "overflow");
  assert.equal(a.todoById("full").sub.length, 20);
  todos.addTodoSub(a, "a", "  child  ");
  assert.equal(a.todoById("a").sub.at(-1).text, "child");
  const subId = a.todoById("a").sub[0].id;
  todos.toggleTodoSub(a, "missing", subId);
  todos.toggleTodoSub(a, "a", subId);
  assert.equal(a.todoById("a").sub[0].done, true);
  todos.deleteTodoSub(a, "a", "missing");
  todos.deleteTodoSub(a, "a", subId);
  assert.equal(a.todoById("a").sub.length, 0);

  a.state.pendingTodoId = "a";
  a.ui.renaming = { kind: "todo", id: "a" };
  a.ui.expanded["todo:a"] = true;
  a.inputs.set("note:todo:a", { release() { this.released = true; } });
  todos.deleteTodo(a, "missing");
  assert.equal(a.ui.renaming?.id, "a");
  todos.deleteTodo(a, "a");
  assert.deepEqual(a.state.todos.map((x) => x.id), ["b", "c", "full"]);
  assert.equal(a.state.pendingTodoId, null);
  assert.equal(a.ui.renaming, null);
  assert.equal(a.ui.expanded["todo:a"], undefined);
  assert.equal(a.inputs.size, 0);

  todos.clearDone(a);
  assert.deepEqual(a.state.todos.map((x) => x.id), ["b", "full"]);
});

test("todos: clearing done is a no-op when there is nothing to clear", () => {
  const a = app();
  a.state.todos = [todo({ id: "a" })];
  todos.clearDone(a);
  assert.equal(a.mutateCount, 0);
  assert.equal(a.state.todos.length, 1);
});

// ---- dailies -----------------------------------------------------------------

test("dailies: add, toggle, delete and reorder", () => {
  const a = app();
  a.loading = true;
  dailies.addDaily(a);
  assert.equal(a.state.dailies.length, 0);
  a.loading = false;
  a.dailyInput.set_value("   ");
  dailies.addDaily(a);
  assert.equal(a.state.dailies.length, 0);
  assert.equal(a.dailyInput.focused, true);
  a.dailyInput.set_value("  喝水  ");
  dailies.addDaily(a);
  assert.equal(a.state.dailies.length, 1);
  assert.equal(a.state.dailies[0].text, "喝水");
  assert.equal(a.dailyInput.value(), "");
  assert.equal(a.commitCount, 1);

  const future = daily({ id: "future", startDate: "2999-01-01" });
  const d1 = daily({ id: "d1" });
  const d2 = daily({ id: "d2" });
  a.state.dailies = [d1, d2, future];
  dailies.toggleDaily(a, "missing");
  dailies.toggleDaily(a, "future");
  assert.deepEqual(future.doneDays, []);
  dailies.toggleDaily(a, "d1");
  assert.equal(d1.doneDays.length, 1);

  dailies.moveDaily(a, "missing", 1);
  dailies.moveDaily(a, "d1", -1);
  dailies.moveDaily(a, "d1", 1);
  assert.equal(a.state.dailies[0].id, "d2");
  assert.equal(a.state.dailies[1].id, "d1");

  a.ui.editor = { kind: "daily", id: "d1" };
  a.inputs.set("sub:daily:d1", { release() { this.released = true; } });
  dailies.deleteDaily(a, "missing");
  assert.equal(a.ui.editor?.id, "d1");
  dailies.deleteDaily(a, "d1");
  assert.equal(a.dailyById("d1"), null);
  assert.equal(a.ui.editor, null);
  assert.equal(a.inputs.size, 0);
});

test("dailies: schedule edits, start date, pause, rename, note and sub-items", () => {
  const a = app();
  const d = daily({ id: "d1" });
  a.state.dailies = [d];
  dailies.setDailyFreq(a, "d1", "weekly");
  assert.equal(d.repeat.freq, "weekly");
  dailies.stepDailyEvery(a, "d1", 1);
  assert.equal(d.repeat.every, 2);
  dailies.toggleDailyWeekday(a, "d1", 0);
  assert.equal(d.repeat.days[0], false);
  dailies.stepDailyMonthDay(a, "d1", 1);
  assert.equal(typeof d.repeat.monthDay, "number");

  dailies.setDailyFreq(a, "missing", "daily");
  dailies.shiftDailyStart(a, "missing", 1);
  d.startDate = "not-a-day";
  dailies.shiftDailyStart(a, "d1", 1);
  assert.match(d.startDate, /^\d{4}-\d{2}-\d{2}$/);
  dailies.resetDailyStart(a, "missing");
  d.startDate = "2020-01-01";
  dailies.resetDailyStart(a, "d1");
  assert.notEqual(d.startDate, "2020-01-01");
  const before = a.commitCount;
  dailies.resetDailyStart(a, "d1");
  assert.equal(a.commitCount, before);

  dailies.setDailyPaused(a, "missing", true);
  dailies.setDailyPaused(a, "d1", false);
  assert.equal(d.paused, false);
  dailies.setDailyPaused(a, "d1", true);
  assert.equal(d.paused, true);

  dailies.renameDaily(a, "missing", "X");
  dailies.renameDaily(a, "d1", "  ");
  dailies.renameDaily(a, "d1", "阅读");
  dailies.renameDaily(a, "d1", " 晚间阅读 ");
  assert.equal(d.text, "晚间阅读");

  dailies.setDailyNote(a, "missing", "n");
  dailies.setDailyNote(a, "d1", "");
  dailies.setDailyNote(a, "d1", " 备注 ");
  assert.equal(d.note, "备注");

  dailies.addDailySub(a, "missing", "x");
  dailies.addDailySub(a, "d1", "  ");
  d.sub = Array.from({ length: 20 }, (_, i) => ({ id: "s" + i, text: "x", done: false }));
  dailies.addDailySub(a, "d1", "overflow");
  assert.equal(d.sub.length, 20);
  d.sub = [];
  dailies.addDailySub(a, "d1", " 热身 ");
  assert.equal(d.sub[0].text, "热身");

  dailies.toggleDailySub(a, "missing", "s");
  d.paused = false;
  d.repeat = { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 1 };
  d.startDate = "2999-01-01";
  dailies.toggleDailySub(a, "d1", d.sub[0].id);
  d.startDate = dailiesToday();
  dailies.toggleDailySub(a, "d1", d.sub[0].id);
  assert.equal(d.subDoneIds.includes(d.sub[0].id), true);
  const subId = d.sub[0].id;
  dailies.deleteDailySub(a, "d1", "missing");
  dailies.deleteDailySub(a, "d1", subId);
  assert.equal(d.sub.length, 0);
  assert.deepEqual(d.subDoneIds, []);
});

function dailiesToday() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

// ---- data tools --------------------------------------------------------------

test("data tools: confirmation flags and clear history", () => {
  const a = app();
  const cx = { notifies: 0, notify() { this.notifies += 1; } };
  dataTools.askRestore(a, cx);
  assert.equal(a.ui.settings.confirmRestore, true);
  dataTools.cancelRestore(a, cx);
  assert.equal(a.ui.settings.confirmRestore, false);
  dataTools.askClear(a, cx);
  assert.equal(a.ui.settings.confirmClear, true);
  dataTools.cancelClear(a, cx);
  assert.equal(a.ui.settings.confirmClear, false);

  a.state.sessions = [{}];
  a.state.archive = [{}];
  a.state.streak = { current: 3, longest: 5, lastDay: "2026-12-18" };
  a.state.totals = { trees: 9, withered: 2, minutes: 200 };
  a.ui.expandedDay = "2026-12-18";
  a.ui.doneCard = {};
  dataTools.askClear(a, cx);
  dataTools.clearHistory(a, cx);
  assert.equal(a.ui.settings.confirmClear, false);
  assert.equal(a.ui.expandedDay, null);
  assert.equal(a.ui.doneCard, null);
  assert.deepEqual(a.state.sessions, []);
  assert.deepEqual(a.state.archive, []);
  assert.deepEqual(a.state.streak, { current: 0, longest: 0, lastDay: null });
  assert.deepEqual(a.state.totals, { trees: 0, withered: 0, minutes: 0 });
});

test("data tools: backup success, failure and unavailable spawn", async () => {
  const a = app({ store: { backup: async () => "backup.json" } });
  const cx = makeCx();
  dataTools.backupNow(a, cx);
  await Promise.all(cx.tasks);
  await flush();
  assert.equal(a.ui.settings.backupDone, true);
  assert.equal(a.ui.settings.backupError, null);

  const b = app({ store: { backup: async () => { throw new Error("disk full"); } } });
  const cx2 = makeCx();
  dataTools.backupNow(b, cx2);
  await Promise.all(cx2.tasks);
  assert.match(b.ui.settings.backupError, /disk full/);

  const c = app({ store: { backup: async () => "x" }, cx: { notify() { c.notified = true; } } });
  c.cx = { notify() { c.notified = true; } };
  dataTools.backupNow(c, undefined);
  assert.match(c.ui.settings.backupError, /无法执行备份|备份失败/);
  assert.equal(c.notified, true);
});

test("data tools: restore success, missing, failure and unavailable spawn", async () => {
  const restored = state();
  const a = app({
    store: {
      restoreLatest: async () => restored,
      lastRestoreInfo: { skipped: 2, skippedFuture: 1 },
    },
  });
  const cx = makeCx();
  dataTools.restoreLatest(a, cx);
  await Promise.all(cx.tasks);
  assert.equal(a.adopted.length, 1);
  assert.equal(a.adopted[0], restored);
  assert.equal(a.ui.settings.restoreSkipped, 2);
  assert.equal(a.ui.settings.restoreSkippedFuture, 1);
  assert.equal(a.ui.settings.restoreMissing, false);
  assert.equal(a.undoEntries.length, 1);

  const missing = app({ store: { restoreLatest: async () => null, lastRestoreInfo: { skipped: 0, skippedFuture: 0 } } });
  const cx2 = makeCx();
  dataTools.restoreLatest(missing, cx2);
  await Promise.all(cx2.tasks);
  assert.equal(missing.ui.settings.restoreMissing, true);

  const failed = app({ store: { restoreLatest: async () => { throw new Error("bad"); }, lastRestoreInfo: { skipped: 0, skippedFuture: 0 } } });
  const cx3 = makeCx();
  dataTools.restoreLatest(failed, cx3);
  await Promise.all(cx3.tasks);
  assert.ok(failed.ui.settings.restoreError);

  const unavailable = app({ store: {} });
  unavailable.cx = { notify() { unavailable.notified = true; } };
  dataTools.restoreLatest(unavailable, undefined);
  assert.ok(unavailable.ui.settings.restoreError);
  assert.equal(unavailable.notified, true);
});

// ---- Habitica actions --------------------------------------------------------

test("habitica actions: connect validates, saves credentials and starts a sync", async () => {
  const home = await tempHome("tf-act-connect-");
  resetMock(home);
  try {
    const a = app();
    const cx = makeCx();
    a.habiticaUserInput.set_value("bad id!");
    habiticaActions.connectHabitica(a, cx);
    assert.equal(a.ui.habitica.habiticaFormError, "userId");
    assert.equal(cx.tasks.length, 0);

    a.habiticaUserInput.set_value(PATH);
    a.habiticaTokenInput.set_value("bad token!");
    habiticaActions.connectHabitica(a, cx);
    assert.equal(a.ui.habitica.habiticaFormError, "apiToken");

    a.habiticaTokenInput.set_value(TOKEN);
    habiticaActions.connectHabitica(a, cx);
    await Promise.all(cx.tasks);
    await flush();
    assert.equal(a.ui.habitica.connecting, false);
    assert.equal(a.ui.habitica.habiticaFormError, null);
    assert.equal(a.applied.length, 1);
    assert.equal(a.applied[0].value.userId, PATH);
    assert.equal(a.applied[0].opts.resetMeta, true);
    assert.equal(a.started.length, 1);
    assert.equal(a.habiticaUserInput.value(), "");
    assert.equal(a.habiticaTokenInput.value(), "");
    const saved = await fs.readFile(home + "/data/todo-forest/habitica.json", "utf8");
    assert.match(saved, /user_12345678/);

    const blockedCases = [
      (b) => { b.loading = true; },
      (b) => { b.ui.habitica.connecting = true; },
      (b) => { b.habiticaController.sync.running = true; },
      (b) => { b.habiticaController.sync.disconnecting = true; },
    ];
    for (const block of blockedCases) {
      const blocked = app();
      block(blocked);
      habiticaActions.connectHabitica(blocked, { notify() {} });
      assert.equal(blocked.applied.length, 0);
    }

    const io = app();
    const old = globalThis.__HERDR_MOCK__;
    const broken = Object.create(old);
    Object.defineProperty(broken, "home", { get() { throw new Error("boom"); } });
    globalThis.__HERDR_MOCK__ = broken;
    const cx2 = makeCx();
    habiticaActions.connectHabitica(io, cx2);
    await Promise.all(cx2.tasks);
    globalThis.__HERDR_MOCK__ = old;
    assert.equal(io.ui.habitica.connecting, false);
    assert.equal(io.ui.habitica.habiticaFormError, "io");
    assert.equal(io.applied.length, 0);

    const noSpawn = app();
    noSpawn.cx = { notify() { noSpawn.notified = true; } };
    const res = habiticaActions.connectHabitica(noSpawn, undefined);
    assert.equal(res, null);
    assert.equal(noSpawn.ui.habitica.connecting, false);
    assert.equal(noSpawn.ui.habitica.habiticaFormError, "io");
    assert.equal(noSpawn.notified, true);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("habitica actions: edit, cancel, disconnect request and sync now guards", async () => {
  const home = await tempHome("tf-act-misc-");
  resetMock(home);
  try {
    const cx = { notifies: 0, notify() { this.notifies += 1; } };
    const a = app();
    habiticaActions.cancelEditHabitica(a, cx);
    assert.equal(a.habiticaUserInput.value(), "");
    assert.equal(a.ui.habitica.editingHabitica, false);

    a.habiticaUserInput.set_value("typed");
    habiticaActions.editHabitica(a, cx);
    assert.equal(a.ui.habitica.editingHabitica, true);
    assert.equal(a.ui.habitica.habiticaFocus, "user");
    assert.equal(a.habiticaUserInput.focused, true);
    assert.equal(a.ui.habitica.confirmDisconnect, false);

    const blocked = app({ loading: true });
    habiticaActions.editHabitica(blocked, cx);
    assert.equal(blocked.ui.habitica.editingHabitica, false);

    habiticaActions.requestDisconnect(a, cx);
    assert.equal(a.ui.habitica.confirmDisconnect, true);
    habiticaActions.cancelDisconnect(a, cx);
    assert.equal(a.ui.habitica.confirmDisconnect, false);
    const blockedReq = app({ ui: { habitica: { connecting: true } } });
    habiticaActions.requestDisconnect(blockedReq, cx);
    assert.equal(blockedReq.ui.habitica.confirmDisconnect, false);

    const ctl = a.habiticaController;
    ctl.habitica = { status: "ready", client: {} };
    ctl.sync = { running: false, disconnecting: false, closed: false };
    a.state.habitica.blockedUntil = 0;
    habiticaActions.syncHabiticaNow(a, cx);
    assert.equal(a.started.length, 1);
    ctl.sync.running = true;
    habiticaActions.syncHabiticaNow(a, cx);
    ctl.sync.running = false;
    ctl.sync.disconnecting = true;
    habiticaActions.syncHabiticaNow(a, cx);
    ctl.sync.disconnecting = false;
    ctl.habitica = { status: "missing", client: null };
    habiticaActions.syncHabiticaNow(a, cx);
    ctl.habitica = { status: "ready", client: {} };
    a.state.habitica.blockedUntil = Date.now() + 60000;
    habiticaActions.syncHabiticaNow(a, cx);
    assert.equal(a.started.length, 1);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("habitica actions: disconnect success, refusal, io failure and unavailable spawn", async () => {
  const home = await tempHome("tf-act-disc-");
  resetMock(home);
  try {
    const make = () => {
      const a = app();
      a.beginResult = true;
      a.beginCalls = 0;
      a.endCalls = 0;
      a.waitCalls = 0;
      a.cleared = 0;
      a.applied = [];
      a.started = [];
      a.habiticaController.beginDisconnect = () => { a.beginCalls += 1; return a.beginResult; };
      a.habiticaController.endDisconnect = () => { a.endCalls += 1; };
      a.habiticaController.waitForPass = async () => { a.waitCalls += 1; };
      a.habiticaController.clear = () => { a.cleared += 1; };
      a.habiticaController.apply = (value, opts) => a.applied.push({ value, opts });
      a.habiticaController.start = (c) => a.started.push(c);
      return a;
    };

    const refused = make();
    refused.beginResult = false;
    habiticaActions.disconnectHabitica(refused, makeCx());
    assert.equal(refused.endCalls, 0);

    const ok = make();
    const cx = makeCx();
    habiticaActions.disconnectHabitica(ok, cx);
    await Promise.all(cx.tasks);
    assert.equal(ok.beginCalls, 1);
    assert.equal(ok.endCalls, 1);
    assert.equal(ok.waitCalls, 1);
    assert.equal(ok.cleared, 1);
    assert.equal(ok.ui.habitica.confirmDisconnect, false);

    const closed = make();
    closed.habiticaController.sync = { closed: true };
    const cxClosed = makeCx();
    habiticaActions.disconnectHabitica(closed, cxClosed);
    await Promise.all(cxClosed.tasks);
    assert.equal(closed.endCalls, 1);
    assert.equal(closed.cleared, 0);

    const io = make();
    const old = globalThis.__HERDR_MOCK__;
    const broken = Object.create(old);
    Object.defineProperty(broken, "home", { get() { throw new Error("boom"); } });
    globalThis.__HERDR_MOCK__ = broken;
    const cxIo = makeCx();
    habiticaActions.disconnectHabitica(io, cxIo);
    await Promise.all(cxIo.tasks);
    globalThis.__HERDR_MOCK__ = old;
    assert.equal(io.endCalls, 1);
    assert.equal(io.ui.habitica.habiticaFormError, "io");
    assert.equal(io.cleared, 0);

    const noSpawn = make();
    noSpawn.cx = { notify() { noSpawn.notified = true; } };
    habiticaActions.disconnectHabitica(noSpawn, undefined);
    assert.equal(noSpawn.endCalls, 1);
    assert.equal(noSpawn.ui.habitica.habiticaFormError, "io");
    assert.equal(noSpawn.notified, true);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("species actions: the picker open flag and the persisted species choice", () => {
  const a = app();
  a.state.settings.species = "oak";
  const cx = { notifies: 0, notify() { this.notifies += 1; } };
  speciesActions.setSpeciesOpen(a, true, cx);
  assert.equal(a.ui.speciesOpen, true);
  assert.equal(cx.notifies, 1);
  speciesActions.setSpeciesOpen(a, true, cx);
  assert.equal(cx.notifies, 1, "an unchanged open flag does not repaint");
  speciesActions.setSpeciesOpen(a, false);
  assert.equal(a.ui.speciesOpen, false);

  a.ui.speciesOpen = true;
  speciesActions.chooseSpecies(a, "almanac", cx);
  assert.equal(a.state.settings.species, "almanac");
  assert.equal(a.ui.speciesOpen, false);
  assert.equal(a.commitCount, 1);

  a.ui.speciesOpen = true;
  speciesActions.chooseSpecies(a, "almanac", cx);
  assert.equal(a.commitCount, 1, "choosing the current species just closes the picker");
  assert.equal(a.ui.speciesOpen, false);

  speciesActions.chooseSpecies(a, "not-a-species", cx);
  assert.equal(a.state.settings.species, "oak");
  assert.equal(a.commitCount, 2);
});
