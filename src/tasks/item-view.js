// Pieces shared by the todo and daily lists: the title that turns into a
// rename field when clicked, and the details panel with a note and a
// checklist. The inputs themselves are created by the panel in the click
// handler (a text state cannot be made during a render).

import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { MAX_SUB_ITEMS } from "../focus/text.js";
import * as todos from "./todos.js";
import * as dailies from "./dailies.js";
import { ryaBlocksDaily } from "../habitica/habitica-rya.js";
import { GLYPH, SIZE, checkBox, iconButton, inputRow, press } from "../ui/ui.js";
import { itemKey } from "../core/item-key.js";
import * as inputs from "./inputs.js";

const PREFIX = { todo: "tf-", daily: "tf-d" };
const ACTIONS = {
  todo: {
    note: todos.setTodoNote,
    addSub: todos.addTodoSub,
    toggleSub: todos.toggleTodoSub,
    deleteSub: todos.deleteTodoSub,
  },
  daily: {
    note: dailies.setDailyNote,
    addSub: dailies.addDailySub,
    toggleSub: dailies.toggleDailySub,
    deleteSub: dailies.deleteDailySub,
  },
};

export function itemTitle(v, kind, item, dim) {
  const { S, L, app } = v;
  return press(
    div()
      .flex_1()
      .min_w(0)
      .truncate()
      .rounded(5)
      .text_size(12.3)
      .text_color(dim ? S.dim : S.text)
      .when(dim, (el) => el.line_through()),
    PREFIX[kind] + "text-" + item.id,
    (c) => inputs.openRename(app, kind, item.id, c),
    { hoverBg: S.hover, hoverColor: S.text },
  )
    .tooltip(L.t(kind === "todo" ? "todo.tipRename" : "daily.tipRename"))
    .child(item.text);
}

export function renameField(v, kind, item) {
  const { S, app } = v;
  const state = app.inputs.get("rename:" + itemKey(kind, item.id));
  const el = h_flex()
    .id(PREFIX[kind] + "rename-" + item.id)
    .flex_1()
    .min_w(0)
    .h(26)
    .px(8)
    .items_center()
    .rounded(6)
    .bg(S.inputBg)
    .border_1()
    .border_color(S.accent);
  return state ? el.child(Input.new(state).flex_1().h_full().text_size(12).text_color(S.text)) : el;
}

// The note and checklist under a row. row is a daily's derived row (its
// sub-items are checked per day, and only when the daily is due).
export function itemDetails(v, kind, item, row) {
  const { S, L, app } = v;
  const key = itemKey(kind, item.id);
  const prefix = PREFIX[kind];
  const act = ACTIONS[kind];
  const sub = item.sub ?? [];
  const note = app.inputs.get("note:" + key);
  const subInput = app.inputs.get("sub:" + key);
  const doneIds = kind === "daily" ? row?.subDone ?? [] : [];
  const locked =
    kind === "daily" &&
    !!row &&
    (!row.due || ryaBlocksDaily(app.state, item, app.habiticaController?.habitica?.status === "ready"));
  const children = [];
  if (note) children.push(inputRow(S, note, { id: prefix + "note-" + item.id, height: 30 }));
  for (const s of sub) {
    const done = kind === "daily" ? doneIds.includes(s.id) : !!s.done;
    children.push(
      h_flex()
        .w_full()
        .min_h(26)
        .px(2)
        .gap(6)
        .items_center()
        .child(
          checkBox(S, {
            id: prefix + "subcheck-" + item.id + "-" + s.id,
            checked: done,
            disabled: locked,
            label: s.text,
            onToggle: (c) => act.toggleSub(app, item.id, s.id, c),
          }),
        )
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(11.5)
            .text_color(done ? S.dim : S.text)
            .when(done, (el) => el.line_through())
            .child(s.text),
        )
        .child(
          iconButton(S, {
            id: prefix + "subdel-" + item.id + "-" + s.id,
            glyph: GLYPH.del,
            tip: L.t("todo.tipSubDelete"),
            size: SIZE.smallIcon,
            onClick: (c) => act.deleteSub(app, item.id, s.id, c),
          }),
        ),
    );
  }
  if (subInput && sub.length < MAX_SUB_ITEMS) {
    children.push(inputRow(S, subInput, { id: prefix + "sub-" + item.id, height: 30 }));
  }
  return v_flex()
    .id(prefix + "details-" + item.id)
    .w_full()
    .gap(4)
    .pl(24)
    .pr(4)
    .pb(4)
    .children(children);
}
