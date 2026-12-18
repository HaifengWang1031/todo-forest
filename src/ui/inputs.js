// The panel's text inputs: the two list inputs, and the per-item ones a row
// opens for renaming, a note or a sub-item. A text state needs a live host
// call, so every per-item input is made in a click handler and kept in
// app.inputs until its item is gone or the panel closes.

import { InputState } from "gpui-base";
import { itemKey } from "../core/item-key.js";
import * as todos from "../actions/todos.js";
import * as dailies from "../actions/dailies.js";
import * as habiticaActions from "../habitica/habitica-actions.js";

// One retained text state, made once and kept under its key.
export function itemInput(app, key, placeholder, { value = "", onSubmit, onBlur } = {}) {
  let st = app.inputs.get(key);
  if (st) return st;
  st = InputState.new({ placeholder, value });
  st.on("submit", (_e, c) => onSubmit(st.value(), c));
  if (onBlur) st.on("blur", () => onBlur(st.value()));
  app.inputs.set(key, st);
  return st;
}

export function releaseInput(app, key) {
  const st = app.inputs.get(key);
  if (!st) return;
  st.release();
  app.inputs.delete(key);
}

export function releaseItemInputs(app, kind, id) {
  const key = itemKey(kind, id);
  releaseInput(app, "rename:" + key);
  releaseInput(app, "note:" + key);
  releaseInput(app, "sub:" + key);
}

// An item is gone: deleted, or replaced by an undo or a restore.
export function forgetItem(app, kind, id) {
  releaseItemInputs(app, kind, id);
  delete app.ui.expanded[itemKey(kind, id)];
  if (app.ui.renaming?.kind === kind && app.ui.renaming.id === id) app.ui.renaming = null;
  if (app.ui.editor?.kind === kind && app.ui.editor.id === id) app.ui.editor = null;
}

export function resetItemInputs(app) {
  for (const key of Array.from(app.inputs.keys())) releaseInput(app, key);
  app.ui.expanded = {};
  app.ui.renaming = null;
  app.ui.editor = null;
}

export function openRename(app, kind, id, cx) {
  const item = kind === "todo" ? app.todoById(id) : app.dailyById(id);
  if (!item) return;
  cancelRename(app);
  const st = itemInput(app, "rename:" + itemKey(kind, id), app.strings().t("todo.rename"), {
    value: item.text,
    onSubmit: (text, c) => commitRename(app, kind, id, text, c),
    // Clicking elsewhere saves the new name. Deferring by a tick lets an
    // Escape pressed in the same moment cancel it instead.
    onBlur: (text) =>
      app.cx?.timer?.after?.(0, () => {
        if (app.ui.renaming?.kind === kind && app.ui.renaming.id === id) {
          commitRename(app, kind, id, text, app.cx);
        }
      }),
  });
  app.ui.renaming = { kind, id };
  st.focus();
  cx?.notify();
}

export function commitRename(app, kind, id, text, cx) {
  releaseInput(app, "rename:" + itemKey(kind, id));
  app.ui.renaming = null;
  (kind === "todo" ? todos.renameTodo : dailies.renameDaily)(app, id, text, cx);
  cx?.notify();
}

export function cancelRename(app) {
  const r = app.ui.renaming;
  if (!r) return;
  releaseInput(app, "rename:" + itemKey(r.kind, r.id));
  app.ui.renaming = null;
}

export function toggleExpand(app, kind, id, cx) {
  const key = itemKey(kind, id);
  if (app.ui.expanded[key]) {
    app.ui.expanded[key] = false;
    releaseItemInputs(app, kind, id);
  } else {
    const item = kind === "todo" ? app.todoById(id) : app.dailyById(id);
    if (!item) return;
    app.ui.expanded[key] = true;
    ensureDetailInputs(app, kind, id, item);
  }
  cx?.notify();
}

function ensureDetailInputs(app, kind, id, item) {
  const L = app.strings();
  const key = itemKey(kind, id);
  const noteKey = "note:" + key;
  if (!app.inputs.has(noteKey)) {
    const setNote = kind === "todo" ? todos.setTodoNote : dailies.setDailyNote;
    itemInput(app, noteKey, L.t("todo.note"), {
      value: item.note ?? "",
      onSubmit: (text, c) => setNote(app, id, text, c),
      onBlur: (text) =>
        app.cx?.timer?.after?.(0, () => {
          if (app.inputs.has(noteKey)) setNote(app, id, text, app.cx);
        }),
    });
  }
  const subKey = "sub:" + key;
  if (!app.inputs.has(subKey)) {
    const addSub = kind === "todo" ? todos.addTodoSub : dailies.addDailySub;
    itemInput(app, subKey, L.t("todo.subAdd"), {
      onSubmit: (text, c) => {
        addSub(app, id, text, c);
        const st = app.inputs.get(subKey);
        st?.set_value("");
        st?.focus();
      },
    });
  }
}

// The two list inputs. A placeholder is fixed when the state is created, so
// they are remade when the language changes or a state in another language
// is adopted.
export function createInputs(app) {
  const L = app.strings();
  app.input?.release();
  app.dailyInput?.release();
  app.habiticaUserInput?.release();
  app.habiticaTokenInput?.release();
  app.input = InputState.new({ placeholder: L.t("todo.placeholder") });
  app.input.on("submit", (_e, c) => todos.addTodo(app, c));
  app.dailyInput = InputState.new({ placeholder: L.t("daily.placeholder") });
  app.dailyInput.on("submit", (_e, c) => dailies.addDaily(app, c));
  app.habiticaUserInput = InputState.new({ placeholder: L.t("habitica.userPh") });
  app.habiticaUserInput.on("focus", () => {
    app.ui.habiticaFocus = "user";
  });
  app.habiticaUserInput.on("blur", () => {
    if (app.ui.habiticaFocus === "user") app.ui.habiticaFocus = null;
  });
  app.habiticaUserInput.on("submit", (_e, c) => {
    app.habiticaTokenInput?.focus();
    c?.notify?.();
  });
  app.habiticaTokenInput = InputState.new({ placeholder: L.t("habitica.tokenPh") });
  app.habiticaTokenInput.set_masked(true);
  app.habiticaTokenInput.on("focus", () => {
    app.ui.habiticaFocus = "token";
  });
  app.habiticaTokenInput.on("blur", () => {
    if (app.ui.habiticaFocus === "token") app.ui.habiticaFocus = null;
  });
  app.habiticaTokenInput.on("submit", (_e, c) => habiticaActions.connectHabitica(app, c));
  app.inputLang = L.lang;
}

export function rebuildInputs(app) {
  const userId = app.habiticaUserInput?.value?.() ?? "";
  const token = app.habiticaTokenInput?.value?.() ?? "";
  const focus = app.ui.habiticaFocus;
  resetItemInputs(app);
  createInputs(app);
  if (userId) app.habiticaUserInput.set_value(userId);
  if (token) app.habiticaTokenInput.set_value(token);
  if (focus === "token") app.habiticaTokenInput.focus();
  else if (focus === "user") app.habiticaUserInput.focus();
}

export function releaseAll(app) {
  for (const key of Array.from(app.inputs.keys())) releaseInput(app, key);
  app.input?.release();
  app.dailyInput?.release();
  app.habiticaUserInput?.release();
  app.habiticaTokenInput?.release();
}
