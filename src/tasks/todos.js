// Todo actions: add, tick, rename, reorder, delete, and the note and
// sub-items under a todo. Each function changes app.state and commits through
// the panel, so persistence, undo and repaint stay in one place.

import { MAX_SUB_ITEMS, NOTE_LIMIT, cleanText, newId } from "../focus/text.js";
import { rememberDeleted } from "../habitica/sync-state.js";
import * as sessions from "../focus/sessions.js";
import { forgetItem } from "../actions/ui-actions.js";

export function addTodo(app, cx) {
  if (app.loading) return;
  const text = cleanText(app.input.value());
  if (!text) {
    app.input.focus();
    return;
  }
  app.state.todos.unshift({
    id: newId("t"),
    text,
    note: "",
    sub: [],
    done: false,
    createdAt: Date.now(),
    doneAt: null,
  });
  app.input.set_value("");
  app.input.focus();
  app.commit(cx);
}

export function toggleTodo(app, id, cx) {
  const todo = app.todoById(id);
  if (!todo) return;
  todo.done = !todo.done;
  todo.doneAt = todo.done ? Date.now() : null;
  if (todo.done && app.state.pendingTodoId === id) app.state.pendingTodoId = null;
  app.commit(cx);
}

// Tick a todo off for good: the completion toast's action, and the button on
// the row a finished session points at.
export function completeTodo(app, id, cx) {
  if (app.loading) return;
  const todo = app.todoById(id);
  if (!todo || todo.done) {
    if (app.state.pendingTodoId === id) app.state.pendingTodoId = null;
    app.commit(cx);
    return;
  }
  todo.done = true;
  todo.doneAt = Date.now();
  if (app.state.pendingTodoId === id) app.state.pendingTodoId = null;
  app.commit(cx);
}

export function completePending(app, cx) {
  if (app.loading) return;
  const id = app.state.pendingTodoId;
  if (id) completeTodo(app, id, cx);
}

export function dismissPending(app, cx) {
  app.state.pendingTodoId = null;
  app.commit(cx);
}

export function startFocusOn(app, id, cx) {
  const todo = app.todoById(id);
  if (todo) sessions.startFocus(app, cx, todo);
}

export function deleteTodo(app, id, cx) {
  const todo = app.todoById(id);
  if (!todo) return;
  app.mutate(
    app.strings().t("undo.deletedTodo", todo.text),
    () => {
      rememberDeleted(app.state, todo);
      app.state.todos = app.state.todos.filter((t) => t.id !== id);
      if (app.state.pendingTodoId === id) app.state.pendingTodoId = null;
      forgetItem(app, "todo", id);
    },
    cx,
  );
}

// Up or down among the open todos; done ones keep their place.
export function moveTodo(app, id, delta, cx) {
  const open = app.state.todos.filter((t) => !t.done);
  const i = open.findIndex((t) => t.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= open.length) return;
  const list = app.state.todos;
  const a = list.indexOf(open[i]);
  const b = list.indexOf(open[j]);
  [list[a], list[b]] = [list[b], list[a]];
  app.commit(cx);
}

export function clearDone(app, cx) {
  const done = app.state.todos.filter((t) => t.done);
  if (!done.length) return;
  app.mutate(
    app.strings().t("undo.clearedDone", done.length),
    () => {
      for (const t of done) {
        rememberDeleted(app.state, t);
        forgetItem(app, "todo", t.id);
      }
      app.state.todos = app.state.todos.filter((t) => !t.done);
    },
    cx,
  );
}

export function renameTodo(app, id, text, cx) {
  const todo = app.todoById(id);
  const next = cleanText(text);
  if (!todo || !next || next === todo.text) return;
  app.mutate(
    app.strings().t("undo.renamed", next),
    () => {
      todo.text = next;
    },
    cx,
  );
}

export function setTodoNote(app, id, text, cx) {
  const todo = app.todoById(id);
  if (!todo) return;
  const note = cleanText(text, NOTE_LIMIT);
  if (note === (todo.note ?? "")) return;
  todo.note = note;
  app.commit(cx);
}

export function addTodoSub(app, id, text, cx) {
  const todo = app.todoById(id);
  const clean = cleanText(text);
  if (!todo || !clean || (todo.sub?.length ?? 0) >= MAX_SUB_ITEMS) return;
  todo.sub = [...(todo.sub ?? []), { id: newId("s"), text: clean, done: false }];
  app.commit(cx);
}

export function toggleTodoSub(app, id, subId, cx) {
  const todo = app.todoById(id);
  if (!todo) return;
  todo.sub = (todo.sub ?? []).map((s) => (s.id === subId ? { ...s, done: !s.done } : s));
  app.commit(cx);
}

export function deleteTodoSub(app, id, subId, cx) {
  const todo = app.todoById(id);
  const sub = todo?.sub?.find((s) => s.id === subId);
  if (!sub) return;
  app.mutate(
    app.strings().t("undo.deletedSub", sub.text),
    () => {
      todo.sub = todo.sub.filter((s) => s.id !== subId);
    },
    cx,
  );
}
