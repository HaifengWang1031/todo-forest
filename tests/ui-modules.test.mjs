// Direct tests for the small UI-facing helpers: retained inputs, Escape
// handling, the theme map, spawn fallbacks and the shared Habitica form reset.
import test from "node:test";
import assert from "node:assert/strict";
import { makeCx, runAfterTimers } from "./helpers.mjs";
import { createStrings } from "../src/strings/strings.js";

const { InputState } = await import("gpui-base");
const inputs = await import("../src/tasks/inputs.js");
const uiActions = await import("../src/actions/ui-actions.js");
const keyboard = await import("../src/app/keyboard.js");
const { buildTheme } = await import("../src/ui/theme.js");
const { spawnFrom, spawnTask } = await import("../src/app/spawn-task.js");
const { resetHabiticaForm } = await import("../src/habitica/habitica-form.js");

const L = createStrings("zh");

const fakeInput = (initial = "") => {
  let value = initial;
  return {
    focused: false,
    blurred: false,
    values: [],
    value: () => value,
    set_value(next) {
      value = String(next);
      this.values.push(value);
    },
    focus() {
      this.focused = true;
    },
    blur() {
      this.blurred = true;
    },
    release() {
      this.released = true;
    },
  };
};

const app = (over = {}) => {
  const today = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const day = today.getFullYear() + "-" + p(today.getMonth() + 1) + "-" + p(today.getDate());
  const a = {
    loading: false,
    strings: () => L,
    inputs: new Map(),
    cx: makeCx(),
    ui: {
      expanded: {},
      renaming: null,
      editor: null,
      confirmGiveUp: false,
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
        habiticaFocus: null,
        editingHabitica: false,
        habiticaFormError: null,
        confirmDisconnect: false,
        connecting: false,
      },
    },
    state: {
      settings: { lang: "zh" },
      todos: [
        { id: "t1", text: "写周报", note: "", sub: [], done: false, createdAt: 1, doneAt: null },
        { id: "t2", text: "读书", note: "n", sub: [], done: false, createdAt: 2, doneAt: null },
      ],
      dailies: [
        {
          id: "d1",
          text: "阅读",
          note: "",
          createdAt: 1,
          startDate: day,
          paused: false,
          repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 1 },
          doneDays: [],
          sub: [],
          subDoneDay: null,
          subDoneIds: [],
        },
      ],
    },
    commitCount: 0,
    mutated: [],
  };
  for (const [k, v] of Object.entries(over)) {
    if (k === "ui") {
      const { settings, habitica, ...rest } = v;
      Object.assign(a.ui, rest);
      if (settings) Object.assign(a.ui.settings, settings);
      if (habitica) Object.assign(a.ui.habitica, habitica);
    } else a[k] = v;
  }
  a.todoById = (id) => a.state.todos.find((t) => t.id === id) ?? null;
  a.dailyById = (id) => a.state.dailies.find((d) => d.id === id) ?? null;
  a.commit = () => {
    a.commitCount += 1;
  };
  a.mutate = (label, change) => {
    a.mutated.push(label);
    change();
    a.commit();
  };
  return a;
};

test("inputs: list inputs wire submit, focus and password settings", () => {
  const a = app();
  a.input = fakeInput("old");
  a.dailyInput = fakeInput();
  a.habiticaUserInput = fakeInput();
  a.habiticaTokenInput = fakeInput();
  inputs.createInputs(a);
  assert.equal(a.inputLang, "zh");
  assert.ok(a.input instanceof InputState);
  assert.equal(a.input.handlers.submit.length, 1);
  assert.equal(a.dailyInput.handlers.submit.length, 1);
  assert.equal(a.habiticaTokenInput.masked, true);

  a.loading = false;
  a.input.set_value("  新待办  ");
  a.input.handlers.submit[0]({}, {});
  assert.equal(a.state.todos[0].text, "新待办");
  assert.equal(a.input.value(), "");
  assert.equal(a.input.focused, true);

  a.dailyInput.set_value("  新每日  ");
  a.dailyInput.handlers.submit[0]({}, {});
  assert.equal(a.state.dailies[0].text, "新每日");

  a.habiticaUserInput.focus();
  assert.equal(a.ui.habitica.habiticaFocus, "user");
  a.habiticaUserInput.blur();
  assert.equal(a.ui.habitica.habiticaFocus, null);
  let notifies = 0;
  a.habiticaUserInput.handlers.submit[0]({}, { notify: () => { notifies += 1; } });
  assert.equal(a.habiticaTokenInput.focused, true);
  assert.equal(notifies, 1);
  a.habiticaTokenInput.focus();
  assert.equal(a.ui.habitica.habiticaFocus, "token");
  a.habiticaTokenInput.blur();
  assert.equal(a.ui.habitica.habiticaFocus, null);
  a.loading = true;
  a.habiticaTokenInput.handlers.submit[0]({}, {});
});

test("inputs: retained item inputs, blur commits and expansion", () => {
  const a = app();
  let submitted = null;
  let blurred = null;
  const st = inputs.itemInput(a, "k", "ph", {
    value: "v",
    onSubmit: (text, c) => { submitted = [text, c]; },
    onBlur: (text) => { blurred = text; },
  });
  assert.equal(inputs.itemInput(a, "k", "other"), st);
  st.set_value("new");
  st.handlers.submit[0]({}, "ctx");
  st.handlers.blur[0]();
  assert.deepEqual(submitted, ["new", "ctx"]);
  assert.equal(blurred, "new");
  const noHandlers = inputs.itemInput(a, "plain", "ph");
  assert.equal(noHandlers.handlers.blur, undefined);
  inputs.releaseInput(a, "plain");

  inputs.releaseInput(a, "missing");
  inputs.releaseInput(a, "k");
  assert.equal(a.inputs.has("k"), false);

  a.ui.renaming = { kind: "todo", id: "t1" };
  a.ui.editor = { kind: "todo", id: "t1" };
  a.inputs.set("rename:todo:t1", { released: false, release() { this.released = true; } });
  a.inputs.set("note:todo:t1", { released: false, release() { this.released = true; } });
  a.inputs.set("sub:todo:t1", { released: false, release() { this.released = true; } });
  uiActions.forgetItem(a, "todo", "t1");
  assert.equal(a.ui.renaming, null);
  assert.equal(a.ui.editor, null);
  assert.equal(a.inputs.size, 0);
  a.ui.renaming = { kind: "daily", id: "d1" };
  uiActions.forgetItem(a, "todo", "t2");
  assert.deepEqual(a.ui.renaming, { kind: "daily", id: "d1" });

  a.ui.expanded["todo:t1"] = true;
  a.inputs.set("rename:todo:t1", { released: false, release() { this.released = true; } });
  inputs.resetItemInputs(a);
  assert.deepEqual(a.ui.expanded, {});
  assert.equal(a.ui.renaming, null);
  assert.equal(a.ui.editor, null);
  assert.equal(a.inputs.size, 0);
});

test("inputs: rename opens, cancels, blurs into a commit and skips missing items", () => {
  const a = app();
  const cx = makeCx();
  inputs.openRename(a, "todo", "missing", cx);
  assert.equal(a.ui.renaming, null);
  inputs.openRename(a, "todo", "t1", cx);
  assert.deepEqual(a.ui.renaming, { kind: "todo", id: "t1" });
  const st = a.inputs.get("rename:todo:t1");
  assert.equal(st.value(), "写周报");
  assert.equal(st.focused, true);
  assert.ok(cx.notifies >= 1);

  // Opening another rename cancels the first one.
  inputs.openRename(a, "daily", "d1", cx);
  assert.equal(a.inputs.has("rename:todo:t1"), false);
  assert.deepEqual(a.ui.renaming, { kind: "daily", id: "d1" });

  inputs.cancelRename(a);
  assert.equal(a.ui.renaming, null);
  inputs.cancelRename(a);

  inputs.openRename(a, "todo", "t1", cx);
  const renameSt = a.inputs.get("rename:todo:t1");
  renameSt.set_value("改名后");
  renameSt.handlers.blur[0]();
  runAfterTimers(a.cx);
  assert.equal(a.todoById("t1").text, "改名后");
  assert.equal(a.ui.renaming, null);
  assert.equal(a.inputs.has("rename:todo:t1"), false);

  inputs.openRename(a, "daily", "d1", cx);
  const dailySt = a.inputs.get("rename:daily:d1");
  dailySt.set_value("新阅读");
  dailySt.handlers.submit[0]({}, cx);
  assert.equal(a.dailyById("d1").text, "新阅读");
  assert.equal(a.ui.renaming, null);
});

test("inputs: expanding rows creates note and sub inputs with blur and focus behavior", () => {
  const a = app();
  const cx = makeCx();
  inputs.toggleExpand(a, "todo", "missing", cx);
  assert.equal(a.ui.expanded["todo:missing"], undefined);

  inputs.toggleExpand(a, "todo", "t1", cx);
  assert.equal(a.ui.expanded["todo:t1"], true);
  const note = a.inputs.get("note:todo:t1");
  const sub = a.inputs.get("sub:todo:t1");
  assert.ok(note && sub);
  assert.equal(note.value(), "");
  note.set_value("  新备注 ");
  note.handlers.blur[0]();
  runAfterTimers(a.cx);
  assert.equal(a.todoById("t1").note, "新备注");
  sub.set_value("  子项 ");
  sub.handlers.submit[0]({}, cx);
  assert.equal(a.todoById("t1").sub.at(-1).text, "子项");
  assert.equal(sub.value(), "");
  assert.equal(sub.focused, true);

  inputs.toggleExpand(a, "todo", "t1", cx);
  assert.equal(a.ui.expanded["todo:t1"], false);
  assert.equal(a.inputs.has("note:todo:t1"), false);

  inputs.toggleExpand(a, "daily", "d1", cx);
  const dNote = a.inputs.get("note:daily:d1");
  const dSub = a.inputs.get("sub:daily:d1");
  assert.equal(dNote.value(), "");
  dNote.set_value("每日备注");
  dNote.handlers.blur[0]();
  runAfterTimers(a.cx);
  assert.equal(a.dailyById("d1").note, "每日备注");
  dSub.set_value("每日子项");
  dSub.handlers.submit[0]({}, cx);
  assert.equal(a.dailyById("d1").sub.at(-1).text, "每日子项");
});

test("inputs: rebuild keeps credentials and focus, releaseAll clears everything", () => {
  const a = app();
  a.input = fakeInput("old");
  a.dailyInput = fakeInput();
  a.habiticaUserInput = fakeInput();
  a.habiticaTokenInput = fakeInput();
  inputs.createInputs(a);
  a.habiticaUserInput.set_value("user_12345678");
  a.habiticaTokenInput.set_value("secret_token_abc");
  a.habiticaTokenInput.focus();
  a.inputs.set("rename:todo:t1", { released: false, release() { this.released = true; } });

  inputs.rebuildInputs(a);
  assert.equal(a.habiticaUserInput.value(), "user_12345678");
  assert.equal(a.habiticaTokenInput.value(), "secret_token_abc");
  assert.equal(a.ui.habitica.habiticaFocus, "token");
  assert.equal(a.habiticaTokenInput.focused, true);
  assert.equal(a.inputs.size, 0);
  assert.equal(a.inputLang, "zh");

  a.habiticaUserInput.set_value("user_12345678");
  a.habiticaUserInput.focus();
  inputs.rebuildInputs(a);
  assert.equal(a.ui.habitica.habiticaFocus, "user");
  assert.equal(a.habiticaUserInput.focused, true);

  a.inputs.set("note:todo:t1", { released: false, release() { this.released = true; } });
  inputs.releaseAll(a);
  assert.equal(a.inputs.size, 0);
  assert.equal(a.input.released, true);
  assert.equal(a.dailyInput.released, true);
  assert.equal(a.habiticaUserInput.released, true);
  assert.equal(a.habiticaTokenInput.released, true);
});

test("keyboard: Escape backs out of rename, editor, Habitica edit and confirmations", () => {
  const k = (ui) => {
    const a = app({ ui });
    const cx = makeCx();
    return { a, cx };
  };
  let x = k({ renaming: { kind: "todo", id: "t1" } });
  keyboard.handleKeyDown(x.a, { keystroke: "enter" }, x.cx);
  assert.equal(x.cx.notifies, 0);
  keyboard.handleKeyDown(x.a, { keystroke: "escape" }, x.cx);
  assert.equal(x.a.ui.renaming, null);
  assert.equal(x.cx.stopped, 1);
  assert.equal(x.cx.notifies, 1);

  x = k({ editor: { kind: "daily", id: "d1" } });
  keyboard.handleKeyDown(x.a, { keystroke: "escape" }, x.cx);
  assert.equal(x.a.ui.editor, null);
  assert.equal(x.cx.stopped, 1);

  x = k({ habitica: { editingHabitica: true, habiticaFocus: "user", habiticaFormError: "io", confirmDisconnect: true } });
  x.a.habiticaUserInput = fakeInput("user_12345678");
  x.a.habiticaTokenInput = fakeInput("secret_token_abc");
  keyboard.handleKeyDown(x.a, { keystroke: "escape" }, x.cx);
  assert.equal(x.a.ui.habitica.editingHabitica, false);
  assert.equal(x.a.ui.habitica.habiticaFocus, null);
  assert.equal(x.a.ui.habitica.habiticaFormError, null);
  assert.equal(x.a.ui.habitica.confirmDisconnect, false);
  assert.equal(x.a.habiticaUserInput.value(), "");
  assert.equal(x.a.habiticaTokenInput.value(), "");
  assert.equal(x.cx.stopped, 1);
  assert.equal(x.cx.notifies, 1);

  x = k({
    confirmGiveUp: true,
    settings: { confirmClear: true, confirmRestore: true },
    habitica: { confirmDisconnect: true },
  });
  keyboard.handleKeyDown(x.a, { keystroke: "escape" }, x.cx);
  assert.equal(x.a.ui.confirmGiveUp, false);
  assert.equal(x.a.ui.settings.confirmClear, false);
  assert.equal(x.a.ui.settings.confirmRestore, false);
  assert.equal(x.a.ui.habitica.confirmDisconnect, false);
  assert.equal(x.cx.stopped, 1);

  x = k({});
  keyboard.handleKeyDown(x.a, { keystroke: "escape" }, x.cx);
  assert.equal(x.cx.stopped, 0);
  assert.equal(x.cx.notifies, 0);
});

test("theme: maps full and sparse token sets with fallbacks", () => {
  const full = buildTheme({
    background: "bg",
    surface: "surf",
    border: "bd",
    raised: "raised",
    input: "input",
    foreground: "fg",
    muted: "muted",
    dim: "dim",
    accent: "accent",
    accent_foreground: "accentInk",
    solid: "solid",
    solid_foreground: "solidInk",
    blocked: "danger",
    hover: "hover",
    selected: "selected",
    idle: "idle",
  });
  assert.equal(full.panelBg, "bg");
  assert.equal(full.cardBg, "surf");
  assert.equal(full.cardBorder, "bd");
  assert.equal(full.subCardBg, "raised");
  assert.equal(full.inputBg, "bg");
  assert.equal(full.inputBorder, "input");
  assert.equal(full.text, "fg");
  assert.equal(full.muted, "muted");
  assert.equal(full.dim, "dim");
  assert.equal(full.accent, "accent");
  assert.equal(full.accentInk, "accentInk");
  assert.equal(full.solid, "solid");
  assert.equal(full.solidInk, "solidInk");
  assert.equal(full.danger, "danger");
  assert.equal(full.dangerInk, "accentInk");
  assert.equal(full.hover, "hover");
  assert.equal(full.selected, "selected");
  assert.equal(full.selectedBorder, "accent");
  assert.equal(full.ring, "idle");
  assert.equal(full.plant, "muted");
  assert.equal(full.clock, "fg");
  assert.equal(full.cardRadius, 14);
  assert.equal(full.rowRadius, 7);

  const sparse = buildTheme({ surface: "S", border: "B", foreground: "FG", accent: "A", muted: "M" });
  assert.equal(sparse.panelBg, "S");
  assert.equal(sparse.subCardBg, "S");
  assert.equal(sparse.inputBg, "S");
  assert.equal(sparse.dim, "M");
  assert.equal(sparse.accentInk, "FG");
  assert.equal(sparse.solid, "FG");
  assert.equal(sparse.danger, "A");
  assert.equal(sparse.ring, undefined);

  const empty = buildTheme({});
  assert.equal(empty.panelBg, undefined);
  assert.equal(empty.cardBg, undefined);
  assert.equal(empty.danger, undefined);
});

test("spawn-task: chooses the context, catches spawn failures and reports unavailability", () => {
  const body = () => "ran";
  assert.equal(spawnFrom({ spawn: () => "task" }, {}, body), "task");
  assert.equal(spawnFrom(null, { cx: { spawn: () => "app-task" } }, body), "app-task");
  assert.equal(spawnFrom(null, {}, body), null);
  assert.equal(spawnFrom({}, { cx: {} }, body), null);

  let unavailable = 0;
  let notified = 0;
  const failing = { spawn() { throw new Error("refused"); } };
  const task = spawnTask(failing, { cx: { notify: () => { notified += 1; } } }, body, () => { unavailable += 1; });
  assert.equal(task, null);
  assert.equal(unavailable, 1);
  assert.equal(notified, 1);

  spawnTask({}, {}, body);
  const good = spawnTask({ spawn: () => "ok" }, { cx: { notify() {} } }, body, () => { unavailable += 1; });
  assert.equal(good, "ok");
  assert.equal(unavailable, 1);
});

test("habitica-form: reset clears flags and inputs and tolerates missing objects", () => {
  resetHabiticaForm(null);
  resetHabiticaForm({});
  const a = app();
  a.habiticaUserInput = fakeInput("user_12345678");
  a.habiticaTokenInput = fakeInput("secret_token_abc");
  a.ui.habitica.editingHabitica = true;
  a.ui.habitica.habiticaFocus = "token";
  a.ui.habitica.habiticaFormError = "io";
  a.ui.habitica.confirmDisconnect = true;
  resetHabiticaForm(a);
  assert.equal(a.ui.habitica.editingHabitica, false);
  assert.equal(a.ui.habitica.habiticaFocus, null);
  assert.equal(a.ui.habitica.habiticaFormError, null);
  assert.equal(a.ui.habitica.confirmDisconnect, false);
  assert.equal(a.habiticaUserInput.blurred, true);
  assert.equal(a.habiticaTokenInput.blurred, true);
  assert.equal(a.habiticaUserInput.value(), "");
  assert.equal(a.habiticaTokenInput.value(), "");
  resetHabiticaForm({ ui: { habitica: { editingHabitica: true } } });
});
