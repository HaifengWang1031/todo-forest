// The todo card: an input, the open todos, and the done ones behind a
// toggle. Clicking a title renames it; the chevron opens the note and
// checklist.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import * as sessions from "../focus/sessions.js";
import * as todos from "./todos.js";
import { GLYPH, SIZE, badge, card, checkBox, chip, iconButton, inputRow, linkButton, sectionHead } from "../ui/ui.js";
import { itemDetails, itemTitle, renameField } from "./item-view.js";
import { itemKey } from "../core/item-key.js";
import { toggleDoneList } from "../actions/ui-actions.js";
import * as inputs from "./inputs.js";

function todoRow(v, todo, index, total, isDone) {
  const { S, L, app } = v;
  const pending = !isDone && app.state.pendingTodoId === todo.id;
  const renaming = app.ui.renaming?.kind === "todo" && app.ui.renaming.id === todo.id;
  const expanded = !!app.ui.expanded[itemKey("todo", todo.id)];
  const sub = todo.sub ?? [];
  const row = h_flex()
    .id("tf-todo-" + todo.id)
    .w_full()
    .min_h(SIZE.row)
    .py(3)
    .px(4)
    .gap(6)
    .items_center()
    .rounded(7)
    .hover((s) => s.bg(S.hover))
    .child(
      checkBox(S, {
        id: "tf-check-" + todo.id,
        checked: isDone,
        label: todo.text,
        onToggle: (c) => todos.toggleTodo(app, todo.id, c),
      }),
    )
    .child(renaming ? renameField(v, "todo", todo) : itemTitle(v, "todo", todo, isDone));
  if (!renaming && sub.length > 0) {
    row.child(
      div()
        .flex_none()
        .text_size(10.2)
        .text_color(S.dim)
        .child(L.t("todo.subProgress", sub.filter((s) => s.done).length, sub.length)),
    );
  }
  if (!renaming && todo.habiticaDetached === true) row.child(badge(S, L.t("habitica.localOnly")));
  if (pending) {
    row.child(
      chip(S, {
        id: "tf-confirm-" + todo.id,
        text: L.t("todo.confirm"),
        tip: L.t("todo.tipConfirm"),
        tone: "accent",
        onClick: (c) => todos.completeTodo(app, todo.id, c),
      }),
    );
  }
  if (!isDone) {
    row.child(
      iconButton(S, {
        id: "tf-play-" + todo.id,
        glyph: GLYPH.play,
        tip: L.t("todo.tipPlay"),
        onClick: (c) => sessions.startFocus(app, c, todo),
      }),
    );
    if (index > 0) {
      row.child(
        iconButton(S, {
          id: "tf-up-" + todo.id,
          glyph: GLYPH.up,
          tip: L.t("todo.tipUp"),
          onClick: (c) => todos.moveTodo(app, todo.id, -1, c),
        }),
      );
    }
    if (index < total - 1) {
      row.child(
        iconButton(S, {
          id: "tf-down-" + todo.id,
          glyph: GLYPH.down,
          tip: L.t("todo.tipDown"),
          onClick: (c) => todos.moveTodo(app, todo.id, 1, c),
        }),
      );
    }
  }
  row.child(
    iconButton(S, {
      id: "tf-expand-" + todo.id,
      glyph: expanded ? GLYPH.collapse : GLYPH.expand,
      tip: L.t(expanded ? "todo.tipCollapse" : "todo.tipExpand"),
      active: expanded,
      onClick: (c) => inputs.toggleExpand(app, "todo", todo.id, c),
    }),
  );
  row.child(
    iconButton(S, {
      id: "tf-del-" + todo.id,
      glyph: GLYPH.del,
      tip: L.t("todo.tipDelete"),
      onClick: (c) => todos.deleteTodo(app, todo.id, c),
    }),
  );
  const out = v_flex().w_full().gap(3).child(row);
  if (expanded) out.child(itemDetails(v, "todo", todo, null));
  return out;
}

export function renderTodos(v) {
  const { S, L, app } = v;
  const all = app.state.todos;
  const open = all.filter((t) => !t.done);
  const done = all.filter((t) => t.done);
  const el = card(S)
    .child(sectionHead(S, L.t("todo.title"), open.length > 0 ? L.t("todo.open", open.length) : null))
    .child(inputRow(S, app.input, { id: "tf-todo-input" }));
  if (all.length === 0) el.child(div().text_size(11).text_color(S.dim).px(4).child(L.t("todo.empty")));
  el.children(open.map((t, i) => todoRow(v, t, i, open.length, false)));
  if (done.length > 0) {
    const head = h_flex()
      .w_full()
      .items_center()
      .justify_between()
      .child(
        linkButton(S, {
          id: "tf-done-toggle",
          text: (app.ui.showDoneList ? GLYPH.collapse : GLYPH.expand) + " " + L.t("todo.done", done.length),
          color: S.dim,
          onClick: (c) => toggleDoneList(app, c),
        }),
      );
    if (app.ui.showDoneList) {
      head.child(
        linkButton(S, {
          id: "tf-clear-done",
          text: L.t("todo.clearDone"),
          onClick: (c) => todos.clearDone(app, c),
        }),
      );
    }
    el.child(head);
    if (app.ui.showDoneList) el.children(done.map((t, i) => todoRow(v, t, i, done.length, true)));
  }
  return el;
}
