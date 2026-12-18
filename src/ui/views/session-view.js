// The three cards a running timer can show: the focus session, the break,
// and the "it grew" card with its offer to tick the bound todo off.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  TIERS,
  plantArt,
  stageForRatio,
  tierForStage,
  tierSize,
} from "../../focus/plant.js";
import { formatClock } from "../../focus/text.js";
import { BREAK_MINUTES, progressRatio, remainingMs } from "../../focus/focus.js";
import * as sessions from "../../focus/sessions.js";
import * as todos from "../../tasks/todos.js";
import { button, card, linkButton, press } from "../ui.js";
import { askGiveUp, cancelGiveUp, dismissDoneCard } from "../../actions/ui-actions.js";

const tierKeyOf = (x) => (x.tier && TIERS[x.tier] ? x.tier : "sapling");

export function renderFocus(v, a) {
  const { S, L, app } = v;
  const ratio = progressRatio(a, v.now);
  const stage = stageForRatio(ratio);
  const tierKey = tierKeyOf(a);
  const mode = app.state.settings.mode;
  const rest = 1 - ratio;
  const bar = h_flex()
    .w_full()
    .h(5)
    .rounded(3)
    .bg(S.subCardBorder)
    .overflow_hidden()
    .child(div().h_full().bg(S.accent).flex_grow(Math.max(ratio, 0.0001)))
    .when(rest > 0, (el) => el.child(div().h_full().flex_grow(Math.max(rest, 0.0001))));
  const el = card(S, { pad: 12 })
    .items_center()
    .child(
      h_flex()
        .h(82)
        .items_center()
        .justify_center()
        .child(svg(plantArt(tierForStage(stage), a.species)).size(tierSize(tierKey)).flex_none().text_color(S.plant)),
    )
    .child(div().text_size(31).font_semibold().text_color(S.text).child(formatClock(remainingMs(a, v.now))))
    .child(bar);
  if (a.todoText) {
    el.child(
      h_flex()
        .w_full()
        .justify_center()
        .child(div().min_w(0).truncate().text_size(11.5).text_color(S.muted).child(L.t("focus.forTodo", a.todoText))),
    );
  }
  el.child(
    div()
      .text_size(10.5)
      .text_color(S.dim)
      .child(L.t("tier." + tierKey) + " · " + a.plannedMinutes + " " + L.t("dial.unit") + " · " + L.t("focus.mode." + mode)),
  );
  if (app.ui.confirmGiveUp) {
    el.child(
      v_flex()
        .w_full()
        .items_center()
        .gap(7)
        .pt(2)
        .child(div().text_size(11.5).text_color(S.text).child(L.t(mode === "none" ? "focus.giveUpAsk.none" : "focus.giveUpAsk")))
        .child(
          h_flex()
            .gap(8)
            .child(
              button(S, {
                id: "tf-giveup-yes",
                text: L.t(mode === "none" ? "focus.giveUpYes.none" : "focus.giveUpYes"),
                tone: "danger",
                height: 28,
                onClick: (c) => sessions.giveUp(app, c),
              }),
            )
            .child(
              button(S, {
                id: "tf-giveup-no",
                text: L.t("focus.giveUpNo"),
                tone: "quiet",
                height: 28,
                onClick: (c) => cancelGiveUp(app, c),
              }),
            ),
        ),
    );
  } else {
    el.child(
      linkButton(S, {
        id: "tf-giveup",
        text: L.t("focus.giveUp"),
        color: S.dim,
        onClick: (c) => askGiveUp(app, c),
      }),
    );
  }
  return el;
}

export function renderBreak(v, a) {
  const { S, L, app } = v;
  return card(S, { pad: 12 })
    .items_center()
    .child(
      h_flex()
        .h(76)
        .items_center()
        .justify_center()
        .child(svg("mods/todo-forest/art/rest.svg").size(66).flex_none().text_color(S.muted)),
    )
    .child(div().text_size(12).font_semibold().text_color(S.muted).child(L.t("break.title")))
    .child(div().text_size(28).font_semibold().text_color(S.text).child(formatClock(remainingMs(a, v.now))))
    .child(div().text_size(10.5).text_color(S.dim).child(L.t("break.note")))
    .child(
      button(S, {
        id: "tf-skip-break",
        text: L.t("break.skip"),
        tone: "quiet",
        height: 28,
        onClick: (c) => sessions.skipBreak(app, c),
      }),
    );
}

export function renderDone(v) {
  const { S, L, app } = v;
  const s = app.ui.doneCard.session;
  const tierKey = tierKeyOf(s);
  const pending = app.state.pendingTodoId ? app.todoById(app.state.pendingTodoId) : null;
  const el = card(S, { pad: 12 })
    .items_center()
    .child(
      h_flex()
        .h(84)
        .items_center()
        .justify_center()
        .child(svg(plantArt(tierKey, s.species)).size(Math.min(84, tierSize(tierKey) + 8)).flex_none().text_color(S.plant)),
    )
    .child(div().text_size(14).font_semibold().text_color(S.text).child(L.t("done.title")))
    .child(div().text_size(11).text_color(S.dim).child(L.t("done.line", s.plannedMinutes, L.t("tier." + tierKey))));
  if (pending && !pending.done) {
    el.child(
      v_flex()
        .w_full()
        .gap(4)
        .pt(2)
        .child(
          press(
            h_flex().w_full().h(32).px(8).items_center().justify_center().rounded(8).bg(S.accent),
            "tf-done-todo",
            (c) => todos.completeTodo(app, pending.id, c),
            { hoverBg: S.accent, hoverColor: S.accentInk },
          ).child(
            div()
              .min_w(0)
              .truncate()
              .text_size(12)
              .font_medium()
              .text_color(S.accentInk)
              .child(L.t("done.completeTodo", pending.text)),
          ),
        )
        .child(
          h_flex()
            .w_full()
            .justify_center()
            .child(
              linkButton(S, {
                id: "tf-done-dismiss",
                text: L.t("done.dismiss"),
                color: S.dim,
                onClick: (c) => todos.dismissPending(app, c),
              }),
            ),
        ),
    );
  }
  el.child(
    h_flex()
      .w_full()
      .gap(8)
      .pt(2)
      .child(
        button(S, {
          id: "tf-rest",
          text: L.t("done.rest", BREAK_MINUTES),
          grow: true,
          onClick: (c) => sessions.startBreak(app, c),
        }),
      )
      .child(
        button(S, {
          id: "tf-again",
          text: L.t("done.again"),
          tone: "quiet",
          grow: true,
          onClick: (c) => dismissDoneCard(app, c),
        }),
      ),
  );
  return el;
}
