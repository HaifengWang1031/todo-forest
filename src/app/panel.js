// Composition root for the 专注花园 panel. It owns the persisted state, the
// timers, the undo stack and the command loop, and delegates rendering,
// ticking, keyboard handling, sync scheduling and Habitica sync to focused
// modules. Actions live in sessions.js / todos.js / dailies.js / settings.js /
// data-tools.js / habitica-actions.js, the sync controller in
// habitica-controller.js and the drawing in the *-view.js modules.

import { checking, nextCommand, setShared, shared } from "herdr";
import { clampMinutes, dayOf } from "../core/timer.js";
import { summarizeDay } from "../core/stats.js";
import { createStore, defaultState } from "../core/store.js";
import { createStrings } from "../strings/strings.js";
import { preserveUndoSync } from "../habitica/sync-state.js";
import { UNDO_TTL_MS, applyUndo, createUndo } from "../core/undo.js";
import { createDailyCache, createSessionIndex } from "../core/derive.js";
import { runCommands } from "./commands.js";
import { COMPLETE_REQUEST_KEY, LANG_KEY } from "./shared-keys.js";
import * as sessions from "../actions/sessions.js";
import * as inputs from "../ui/inputs.js";
import * as todos from "../actions/todos.js";
import { createHabiticaController } from "../habitica/habitica-controller.js";
import { createAutoSync } from "../habitica/auto-sync.js";
import { periodMsForHours } from "../habitica/sync-period.js";
import { tickPanel } from "./panel-tick.js";
import { renderPanel } from "./panel-render.js";

const EMPTY = [];

// Everything a repaint needs that is not persisted.
function defaultUi() {
  return {
    showSettings: false,
    showDoneList: false,
    confirmGiveUp: false,
    confirmClear: false,
    confirmRestore: false,
    restoreMissing: false,
    restoreSkipped: 0,
    restoreSkippedFuture: 0,
    restoreError: null,
    backupDone: false,
    backupError: null,
    expandedDay: null,
    showAllArchive: false,
    doneCard: null,
    editor: null, // { kind: "daily", id } while a schedule editor is open
    renaming: null, // { kind, id } while a title is being renamed
    expanded: {}, // "kind:id" -> true while the note and sub-items show
    connecting: false,
    editingHabitica: false,
    habiticaFocus: null,
    confirmDisconnect: false,
    habiticaFormError: null,
  };
}

function readShared(key) {
  try {
    const v = shared(key);
    return typeof v === "string" && v ? v : null;
  } catch (e) {
    return null;
  }
}

/**
 * The shared app object passed to actions and controllers.
 * @typedef {Object} App
 * @property {object} state
 * @property {object} ui
 * @property {Map<string, object>} inputs
 * @property {{ drag: boolean, angle: number|null, lastRaw: string|null }} dial
 * @property {string|null} inputLang
 * @property {string|null} lastReq
 * @property {object} stringsCache
 * @property {object} dailyCache
 * @property {object} sessionIndex
 * @property {object} store
 * @property {object} undo
 * @property {object} autoSync
 * @property {object} habitica
 * @property {object} habiticaController
 * @property {object} sync
 * @property {object} cx
 * @property {object=} input
 * @property {object=} dailyInput
 * @property {object=} habiticaUserInput
 * @property {object=} habiticaTokenInput
 * @property {object=} dialFocus
 * @property {number} minutes
 * @property {number} renderDay
 * @property {number} lastTickAt
 * @property {number} heartbeatSaveAt
 * @property {boolean} loading
 * @property {string|null} saveError
 * @property {string|null} notice
 * @property {() => object} strings
 * @property {() => void} save
 * @property {(cx?: object) => void} commit
 * @property {(label: string, change: () => void, cx?: object) => void} mutate
 * @property {(next: object) => void} adoptState
 * @property {(cx?: object, run?: Function, reason?: string) => Promise<object>|null} startSync
 * @property {(value: object, opts?: object) => void} applyHabiticaCredentials
 * @property {() => void} clearHabiticaCredentials
 * @property {() => Promise<void>} loadHabitica
 * @property {() => boolean} beginDisconnect
 * @property {() => void} endDisconnect
 * @property {() => Promise<void>} waitForPass
 * @property {(cx?: object) => void} retrySave
 * @property {(cx?: object) => void} undoLast
 * @property {() => void} scheduleUndoExpiry
 * @property {(kind: string, id: string, cx?: object) => void} openRename
 * @property {(kind: string, id: string, cx?: object) => void} toggleExpand
 * @property {(kind: string, id: string) => void} forgetItem
 * @property {() => void} rebuildInputs
 * @property {() => void} publishLang
 * @property {(kind: string, id: string, cx?: object) => void} toggleEditor
 * @property {(id: string) => object|null} todoById
 * @property {(id: string) => object|null} dailyById
 * @property {(day: string) => object[]} dailyRows
 * @property {(daily: object, day: string) => object} dailyRow
 * @property {(day: string) => object[]} sessionsOn
 * @property {(day: string) => object} daySummary
 * @property {(cx?: object) => void} consumeCompleteRequest
 */

export default class Panel {
  init(cx) {
    this.cx = cx;
    this.state = defaultState();
    this.ui = defaultUi();
    this.minutes = 25;
    this.dial = { drag: false, angle: null, lastRaw: null };
    this.lastReq = null;
    this.lastTickAt = Date.now();
    this.heartbeatSaveAt = 0;
    this.loading = !checking();
    this.saveError = null;
    this.notice = null;
    this.inputs = new Map();
    this.undo = createUndo();
    this.dailyCache = createDailyCache();
    this.sessionIndex = createSessionIndex();
    this.stringsCache = { lang: null, value: null };
    this.store = createStore();
    this.renderDay = dayOf(Date.now());
    this.dialFocus = cx.focus_handle();
    this.habiticaController = createHabiticaController(this);
    this.autoSync = createAutoSync({
      getState: () => this.state,
      getSync: () => this.sync,
      isReady: () => this.habitica?.status === "ready" && !!this.habitica.client,
      isClosed: () => this.sync.closed || this.loading,
      start: (c, reason) => this.startSync(c, undefined, reason),
      after: (ms, fn) => this.cx.timer.after(ms, fn),
      getPeriodMs: () => periodMsForHours(this.state.settings.syncPeriodHours),
    });
    inputs.createInputs(this);
    if (checking()) return;

    cx.spawn(async (c) => {
      try {
        await this.store.load();
      } catch (e) {
        console.warn("todo-forest: load failed", e);
      }
      this.adoptState(this.store.state);
      this.notice = this.store.notice;
      await this.loadHabitica();
      this.loading = false;
      this.lastTickAt = Date.now();
      this.autoSync.start(c);
      sessions.recover(this, c);
      this.consumeCompleteRequest(c);
      this.publishLang();
      c.notify();
    });

    runCommands(cx, nextCommand, {
      "complete-pending": (c) => todos.completePending(this, c),
    });

    cx.timer.every(1000, (c) => this.tick(c));
  }

  get habitica() {
    return this.habiticaController.habitica;
  }

  get sync() {
    return this.habiticaController.sync;
  }

  async close() {
    // Closing has a short host budget: signal the pass to stop at its next
    // request boundary and let the task finish on its own (it skips saving
    // and repainting once closed) instead of waiting for it here.
    this.habiticaController.close();
    this.autoSync.close();
    inputs.releaseAll(this);
    try {
      this.dialFocus?.release?.();
    } catch (e) {
      // The focus handle is already gone with the window.
    }
    try {
      await this.store.whenSaved();
    } catch (e) {
      // The app is leaving; nothing else to do.
    }
  }

  // ---- state ---------------------------------------------------------------

  strings() {
    const lang = this.state.settings.lang;
    if (this.stringsCache.lang !== lang) this.stringsCache = { lang, value: createStrings(lang) };
    return this.stringsCache.value;
  }

  todoById(id) {
    return this.state.todos.find((t) => t.id === id) ?? null;
  }

  dailyById(id) {
    return this.state.dailies.find((d) => d.id === id) ?? null;
  }

  // What each daily looks like on one day, cached until something it depends
  // on is replaced.
  dailyRows(day) {
    const list = this.state.dailies;
    const rows = list.map((d) => this.dailyCache.row(d, day));
    this.dailyCache.sync(list);
    return rows;
  }

  dailyRow(daily, day) {
    return this.dailyCache.row(daily, day);
  }

  sessionsOn(day) {
    return this.sessionIndex.get(this.state.sessions).get(day) ?? EMPTY;
  }

  daySummary(day) {
    return summarizeDay(this.sessionsOn(day));
  }

  // Take a state object as the live one: the store follows it, the dial
  // follows its last minutes, and editing tied to the old items ends.
  adoptState(next) {
    this.state = next;
    this.store.set(next);
    this.minutes = clampMinutes(next.settings.lastMinutes);
    // The list inputs carry the language they were made in, so a state that
    // speaks another one gets them remade — a saved language has to reach the
    // placeholders on load, not only when it is switched in settings.
    if (this.inputLang !== next.settings.lang) inputs.rebuildInputs(this);
    else inputs.resetItemInputs(this);
    this.ui.doneCard = null;
    this.ui.expandedDay = null;
  }

  publishLang() {
    try {
      setShared(LANG_KEY, this.state.settings.lang);
    } catch (e) {
      // The tab-bar copy keeps its default language.
    }
  }

  // ---- persistence ---------------------------------------------------------

  save() {
    if (checking() || this.loading) return;
    this.store.set(this.state);
    this.store.save().then(() => this.afterSave());
  }

  // ---- Habitica -------------------------------------------------------------
  // The pass state machine and disconnect/close transitions live in
  // habitica-controller.js; these stay as the panel's methods so actions and
  // tests keep one entry point.

  loadHabitica() {
    return this.habiticaController.load();
  }

  applyHabiticaCredentials(value, opts) {
    return this.habiticaController.apply(value, opts);
  }

  clearHabiticaCredentials() {
    return this.habiticaController.clear();
  }

  startSync(cx, run, reason) {
    return this.habiticaController.start(cx, run, reason);
  }

  beginDisconnect() {
    return this.habiticaController.beginDisconnect();
  }

  endDisconnect() {
    this.habiticaController.endDisconnect();
  }

  waitForPass() {
    return this.habiticaController.waitForPass();
  }

  // A failed write is shown with a retry; the next successful save clears it.
  afterSave() {
    const err = this.store.lastError;
    const text = err ? String(err?.message ?? err) : null;
    if (text === this.saveError) return;
    this.saveError = text;
    this.cx?.notify();
  }

  retrySave(cx) {
    this.saveError = null;
    this.save();
    cx?.notify();
  }

  commit(cx) {
    this.ui.backupDone = false;
    this.save();
    this.autoSync?.noteLocalChange(this.state);
    cx?.notify();
  }

  // Run a change that can be taken back: remember the state, change it,
  // persist, and offer the undo for a while.
  mutate(label, change, cx) {
    if (this.loading) return;
    this.undo.push(this.state, label);
    change();
    this.commit(cx);
    this.scheduleUndoExpiry();
  }

  scheduleUndoExpiry() {
    this.cx?.timer?.after?.(UNDO_TTL_MS, (c) => {
      if (!this.undo.current()) c?.notify?.();
    });
  }

  undoLast(cx) {
    const entry = this.undo.pop();
    if (!entry) return;
    const restored = applyUndo(entry, this.state, preserveUndoSync);
    if (!restored) return;
    this.adoptState(restored);
    this.commit(cx);
  }

  // ---- item inputs ---------------------------------------------------------
  // A text state needs a live host call, so every per-item input is made in a
  // click handler and kept here until its item is gone or the panel closes.
  // The text states live in inputs.js; these are the entry points the views
  // and the actions call.

  openRename(kind, id, cx) {
    inputs.openRename(this, kind, id, cx);
  }

  toggleExpand(kind, id, cx) {
    inputs.toggleExpand(this, kind, id, cx);
  }

  forgetItem(kind, id) {
    inputs.forgetItem(this, kind, id);
  }

  rebuildInputs() {
    inputs.rebuildInputs(this);
  }

  toggleEditor(kind, id, cx) {
    const open = this.ui.editor?.kind === kind && this.ui.editor.id === id;
    this.ui.editor = open ? null : { kind, id };
    cx?.notify();
  }

  // ---- lifecycle -----------------------------------------------------------

  tick(cx) {
    tickPanel(this, cx);
  }

  // The toggle copy in the tab bar forwards the toast's completion command here
  // because mod commands only reach a visible copy of the mod. The request is a
  // nonce in shared state, so repeating it is harmless and a hidden panel still
  // consumes it on its next tick.
  consumeCompleteRequest(cx) {
    if (checking() || this.loading) return;
    const req = readShared(COMPLETE_REQUEST_KEY);
    if (!req || req === this.lastReq) return;
    this.lastReq = req;
    todos.completePending(this, cx);
    try {
      if (readShared(COMPLETE_REQUEST_KEY) === req) setShared(COMPLETE_REQUEST_KEY, null);
    } catch (e) {
      // lastReq already records it; leaving the nonce in place is harmless.
    }
  }

  // ---- render --------------------------------------------------------------

  render(cx) {
    return renderPanel(this, cx);
  }
}
