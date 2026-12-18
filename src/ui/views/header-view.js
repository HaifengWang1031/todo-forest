// The panel's title bar: mark, name, what the timer is doing, settings.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { press } from "../ui.js";
import { toggleSettings } from "../../actions/settings.js";

function statusPill(v) {
  const { S, L, app } = v;
  const kind = app.state.active.kind;
  return h_flex()
    .h(20)
    .px(8)
    .items_center()
    .rounded_full()
    .bg(S.subCardBg)
    .border_1()
    .border_color(S.subCardBorder)
    .child(div().text_size(9.5).font_medium().text_color(S.accent).child(L.t(kind === "focus" ? "status.focus" : "status.break")));
}

function settingsButton(v) {
  const { S, L, app } = v;
  const open = app.ui.settings.showSettings;
  return press(
    h_flex()
      .h(26)
      .px(10)
      .items_center()
      .rounded_full()
      .bg(open ? S.selected : S.subCardBg)
      .border_1()
      .border_color(open ? S.selectedBorder : S.subCardBorder),
    "tf-settings",
    (c) => toggleSettings(app, c),
    { hoverBg: S.hover, hoverColor: S.text },
  ).child(div().text_size(11).font_medium().text_color(open ? S.text : S.muted).child(L.t("set.title")));
}

export function renderHeader(v) {
  const { S, L, app } = v;
  return h_flex()
    .flex_none()
    .h(50)
    .px(12)
    .items_center()
    .justify_between()
    .bg(S.panelBg)
    .border_b_1()
    .border_color(S.cardBorder)
    .child(
      h_flex()
        .items_center()
        .gap(8)
        .child(
          h_flex()
            .size(28)
            .rounded_full()
            .items_center()
            .justify_center()
            .bg(S.subCardBg)
            .border_1()
            .border_color(S.cardBorder)
            .child(svg("mods/todo-forest/icons/sprout.svg").size(15).flex_none().text_color(S.muted)),
        )
        .child(div().text_size(13.5).font_semibold().text_color(S.text).child(L.t("app.title")))
        .when(!!app.state.active, (el) => el.child(statusPill(v))),
    )
    .child(settingsButton(v));
}
