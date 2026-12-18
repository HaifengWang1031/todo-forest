// Direct tests for the panel's own wiring methods: state lookups, language
// publication, shared-state completion requests, persistence/undo hooks,
// Habitica delegates and close error containment. These import the same base
// module URL of panel.js as bootPanel, so all suites share one module for
// coverage merging.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { dayKey, makeCx, resetMock, runAfterTimers, tempHome, waitFor } from "./helpers.mjs";
import { COMPLETE_REQUEST_KEY, LANG_KEY } from "../src/app/shared-keys.js";

const Panel = (await import("../src/app/panel.js")).default;
const inputs = await import("../src/tasks/inputs.js");
const uiActions = await import("../src/actions/ui-actions.js");

const baseState = () => ({
  version: 3,
  settings: {
    mode: "manual",
    sound: true,
    lastMinutes: 30,
    lang: "zh",
    hideNotDue: false,
    syncPeriodHours: 24,
  },
  active: null,
  pendingTodoId: null,
  todos: [{ id: "t1", text: "写周报", note: "", sub: [], done: false, createdAt: 1, doneAt: null }],
  dailies: [
    {
      id: "d1",
      text: "阅读",
      note: "",
      createdAt: 1,
      startDate: dayKey(),
      paused: false,
      repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 18 },
      doneDays: [],
      sub: [],
      subDoneDay: null,
      subDoneIds: [],
    },
  ],
  sessions: [
    {
      id: "s1",
      kind: "focus",
      date: dayKey(),
      startedAt: 1,
      endedAt: 2,
      plannedMinutes: 25,
      minutes: 25,
      result: "grown",
      cause: null,
      todoId: null,
      todoText: null,
      species: "oak",
      tier: "sapling",
    },
  ],
  archive: [],
  streak: { current: 1, longest: 1, lastDay: dayKey() },
  totals: { trees: 1, withered: 0, minutes: 25 },
  habitica: { lastSyncAt: 0, lastError: null, blockedUntil: 0, timezoneOffset: null, ignored: [] },
});

async function bootBase(name) {
  const home = await tempHome("tf-core-" + name + "-");
  const g = resetMock(home);
  const file = path.join(home, "data/todo-forest/state.json");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(baseState(), null, 2), "utf8");
  const panel = new Panel();
  const cx = makeCx();
  panel.init(cx);
  await waitFor(() => !panel.loading);
  return {
    home,
    g,
    panel,
    cx,
    cleanup: async () => {
      await panel.close();
      await fs.rm(home, { recursive: true, force: true });
    },
  };
}

test("panel: lookups, caches, language publication and input helpers", async () => {
  const ctx = await bootBase("lookups");
  try {
    const { panel, cx, g } = ctx;
    for (const name of [
      "habitica",
      "sync",
      "loadHabitica",
      "applyHabiticaCredentials",
      "clearHabiticaCredentials",
      "startSync",
      "beginDisconnect",
      "endDisconnect",
      "waitForPass",
      "openRename",
      "toggleExpand",
      "forgetItem",
      "rebuildInputs",
      "toggleEditor",
    ]) {
      assert.equal(name in panel, false, "panel no longer forwards " + name);
    }
    assert.equal(panel.todoById("missing"), null);
    assert.equal(panel.todoById("t1").text, "写周报");
    assert.equal(panel.dailyById("missing"), null);
    assert.equal(panel.dailyById("d1").text, "阅读");
    assert.equal(panel.dailyRows(dayKey())[0].daily.id, "d1");
    assert.equal(panel.dailyRow(panel.dailyById("d1"), dayKey()).daily.id, "d1");
    assert.equal(panel.sessionsOn("2000-01-01").length, 0);
    assert.equal(typeof panel.daySummary(dayKey()).grown, "number");

    const L = panel.strings();
    assert.equal(panel.strings(), L);
    panel.publishLang();
    assert.equal(g.shared.get(LANG_KEY), "zh");

    uiActions.toggleEditor(panel, "daily", "d1", cx);
    assert.deepEqual(panel.ui.editor, { kind: "daily", id: "d1" });
    uiActions.toggleEditor(panel, "daily", "d1", cx);
    assert.equal(panel.ui.editor, null);

    inputs.openRename(panel, "todo", "t1", cx);
    assert.deepEqual(panel.ui.renaming, { kind: "todo", id: "t1" });
    inputs.toggleExpand(panel, "todo", "t1", cx);
    assert.equal(panel.ui.expanded["todo:t1"], true);
    panel.ui.editor = { kind: "todo", id: "t1" };
    uiActions.forgetItem(panel, "todo", "t1");
    assert.equal(panel.ui.expanded["todo:t1"], undefined);
    assert.equal(panel.ui.renaming, null);
    assert.equal(panel.ui.editor, null);

    inputs.rebuildInputs(panel);
    assert.equal(panel.inputLang, "zh");
    panel.tick(cx);
    assert.ok(panel.render(cx));
  } finally {
    await ctx.cleanup();
  }
});

test("panel: shared-state failures are isolated and completion requests run once", async () => {
  const ctx = await bootBase("shared");
  try {
    const { panel, cx, g } = ctx;
    const original = g.shared;
    g.shared = {
      get() {
        throw new Error("no shared state");
      },
      set() {
        throw new Error("no shared state");
      },
    };
    panel.publishLang();
    panel.consumeCompleteRequest(cx);
    assert.equal(panel.lastReq, null);

    g.shared = {
      get(key) {
        return key === COMPLETE_REQUEST_KEY ? "req-1" : null;
      },
      set() {
        throw new Error("readonly");
      },
    };
    panel.state.pendingTodoId = "t1";
    panel.consumeCompleteRequest(cx);
    assert.equal(panel.lastReq, "req-1");
    assert.equal(panel.todoById("t1").done, true);
    assert.equal(panel.state.pendingTodoId, null);

    panel.consumeCompleteRequest(cx);
    assert.equal(panel.todoById("t1").done, true);
    g.shared = original;
    await panel.store.whenSaved();
  } finally {
    await ctx.cleanup();
  }
});

test("panel: mutate, undo, expiry, save failure banner and retry", async () => {
  const ctx = await bootBase("persist");
  try {
    const { panel, cx } = ctx;
    panel.mutate(
      "renamed",
      () => {
        panel.todoById("t1").text = "改名";
      },
      cx,
    );
    assert.equal(panel.todoById("t1").text, "改名");
    assert.ok(panel.undo.current());

    panel.undoLast(cx);
    assert.equal(panel.todoById("t1").text, "写周报");
    await panel.store.whenSaved();
    const quiet = cx.notifies;
    panel.undoLast(cx);
    assert.equal(cx.notifies, quiet);

    panel.scheduleUndoExpiry();
    runAfterTimers(cx);
    assert.ok(cx.notifies > quiet);

    panel.saveError = "old";
    Object.defineProperty(panel.store, "lastError", { configurable: true, get: () => ({ message: "disk full" }) });
    const before = cx.notifies;
    panel.afterSave();
    assert.equal(panel.saveError, "disk full");
    assert.ok(cx.notifies > before);
    panel.afterSave();
    Object.defineProperty(panel.store, "lastError", { configurable: true, get: () => null });
    panel.afterSave();
    assert.equal(panel.saveError, null);

    panel.saveError = "retry";
    panel.retrySave(cx);
    await panel.store.whenSaved();
    assert.equal(panel.saveError, null);

    panel.ui.settings.backupDone = true;
    panel.commit(cx);
    await panel.store.whenSaved();
    assert.equal(panel.ui.settings.backupDone, false);
  } finally {
    await ctx.cleanup();
  }
});

test("panel: Habitica controller use and close tolerate a vanished host", async () => {
  const ctx = await bootBase("close");
  const { panel, home } = ctx;
  panel.habiticaController.apply({ userId: "user_12345678", apiToken: "secret_token_abc" }, { resetMeta: true });
  assert.equal(panel.habiticaController.habitica.status, "ready");
  assert.equal(panel.habiticaController.habitica.maskedId, "user…5678");
  panel.habiticaController.clear();
  assert.equal(panel.habiticaController.habitica.status, "missing");
  await panel.store.whenSaved();

  panel.dialFocus.release = () => {
    throw new Error("focus handle is gone");
  };
  panel.store.whenSaved = async () => {
    throw new Error("host left");
  };
  await panel.close();
  await fs.rm(home, { recursive: true, force: true });
});
