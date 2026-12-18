// The settings card: how an interruption is judged, the sound, what the
// daily list shows, the language, and the data tools (backup, restore, clear).

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import * as settings from "../../actions/settings.js";
import * as dataTools from "../../actions/data-tools.js";
import { button, card, chip, linkButton, press, segment, toggle } from "../ui.js";
import { renderHabiticaSection } from "../../habitica/habitica-view.js";

const MODES = ["leave", "manual", "none"];
const LANGS = ["zh", "en"];

function modeRow(v, mode) {
  const { S, L, app } = v;
  const sel = app.state.settings.mode === mode;
  return press(
    h_flex().w_full().gap(8).items_start().p(6).rounded(7).bg(sel ? S.selected : S.subCardBg),
    "tf-mode-" + mode,
    (c) => settings.setMode(app, mode, c),
  )
    .child(
      h_flex()
        .size(14)
        .flex_none()
        .mt(2)
        .rounded_full()
        .border_1()
        .border_color(sel ? S.accent : S.inputBorder)
        .items_center()
        .justify_center()
        .when(sel, (el) => el.child(div().size(6).rounded_full().bg(S.accent))),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(div().text_size(11.8).text_color(sel ? S.text : S.muted).child(L.t("set.mode." + mode)))
        .child(div().text_size(10.5).text_color(S.dim).child(L.t("set.mode." + mode + "Desc"))),
    );
}

function switchRow(v, { id, label, on, onClick }) {
  const { S } = v;
  return h_flex()
    .w_full()
    .items_center()
    .justify_between()
    .py(3)
    .child(div().text_size(11.8).text_color(S.text).child(label))
    .child(toggle(S, { id, on, onClick, label }));
}

function rule(S) {
  return h_flex().w_full().pt(4).border_t_1().border_color(S.subCardBorder);
}

export function renderSettings(v) {
  const { S, L, app } = v;
  const st = app.state;
  const ui = app.ui.settings;
  const el = card(S, { gap: 6 })
    .child(div().text_size(12).font_semibold().text_color(S.text).child(L.t("set.title")))
    .child(div().text_size(10.5).text_color(S.dim).pt(2).child(L.t("set.modeTitle")))
    .child(v_flex().w_full().gap(3).children(MODES.map((m) => modeRow(v, m))))
    .child(
      rule(S).child(
        switchRow(v, {
          id: "tf-sound",
          label: L.t("set.sound"),
          on: st.settings.sound,
          onClick: (c) => settings.toggleSound(app, c),
        }),
      ),
    )
    .child(
      rule(S).child(
        switchRow(v, {
          id: "tf-hidenotdue",
          label: L.t("set.hideNotDue"),
          on: st.settings.hideNotDue,
          onClick: (c) => settings.toggleHideNotDue(app, c),
        }),
      ),
    )
    .child(
      rule(S)
        .items_center()
        .justify_between()
        .child(div().text_size(11.8).text_color(S.text).child(L.t("set.lang")))
        .child(
          h_flex().gap(5).children(
            LANGS.map((code) =>
              segment(S, {
                id: "tf-lang-" + code,
                text: L.t("set.lang." + code),
                active: st.settings.lang === code,
                onClick: (c) => settings.setLang(app, code, c),
              }),
            ),
          ),
        ),
    )
    .child(rule(S).child(renderHabiticaSection(v)))
    .child(
      rule(S)
        .items_center()
        .justify_between()
        .gap(6)
        .child(div().text_size(11.8).text_color(S.text).child(L.t("set.data")))
        .child(
          h_flex()
            .items_center()
            .gap(4)
            .child(
              chip(S, {
                id: "tf-backup",
                text: ui.backupDone ? L.t("set.backupDone") : L.t("set.backup"),
                onClick: (c) => dataTools.backupNow(app, c),
              }),
            )
            .child(
              chip(S, {
                id: "tf-restore-ask",
                text: L.t("set.restore"),
                onClick: (c) => dataTools.askRestore(app, c),
              }),
            ),
        ),
    );
  if (ui.backupError) {
    el.child(div().text_size(10.5).text_color(S.danger).child(ui.backupError));
  }
  if (ui.confirmRestore) {
    el.child(
      v_flex()
        .gap(6)
        .pt(2)
        .child(div().text_size(11).text_color(S.muted).child(L.t("set.restoreAsk")))
        .child(
          h_flex()
            .gap(8)
            .child(
              button(S, {
                id: "tf-restore-yes",
                text: L.t("set.restoreYes"),
                tone: "danger",
                height: 28,
                onClick: (c) => dataTools.restoreLatest(app, c),
              }),
            )
            .child(
              button(S, {
                id: "tf-restore-no",
                text: L.t("set.cancel"),
                tone: "quiet",
                height: 28,
                onClick: (c) => dataTools.cancelRestore(app, c),
              }),
            ),
        ),
    );
  }
  if (ui.restoreError) {
    el.child(div().text_size(10.5).text_color(S.danger).child(ui.restoreError));
  }
  if (ui.restoreMissing) {
    el.child(div().text_size(10.5).text_color(S.dim).child(L.t(ui.restoreSkipped > 0 ? "set.restoreAllBad" : "set.restoreNone")));
  }
  if (ui.restoreSkipped > 0) {
    const future = ui.restoreSkippedFuture ?? 0;
    const unreadable = ui.restoreSkipped - future;
    if (unreadable > 0) el.child(div().text_size(10.5).text_color(S.dim).child(L.t("set.restoreOlder", unreadable)));
    if (future > 0) el.child(div().text_size(10.5).text_color(S.dim).child(L.t("set.restoreFutureSkipped", future)));
  }
  if (ui.confirmClear) {
    el.child(
      v_flex()
        .gap(6)
        .pt(2)
        .child(div().text_size(11).text_color(S.muted).child(L.t("set.clearAsk")))
        .child(
          h_flex()
            .gap(8)
            .child(
              button(S, {
                id: "tf-clear-yes",
                text: L.t("set.clearYes"),
                tone: "danger",
                height: 28,
                onClick: (c) => dataTools.clearHistory(app, c),
              }),
            )
            .child(
              button(S, {
                id: "tf-clear-no",
                text: L.t("set.cancel"),
                tone: "quiet",
                height: 28,
                onClick: (c) => dataTools.cancelClear(app, c),
              }),
            ),
        ),
    );
  } else {
    el.child(
      linkButton(S, {
        id: "tf-clear-ask",
        text: L.t("set.clear"),
        onClick: (c) => dataTools.askClear(app, c),
      }),
    );
  }
  return el;
}
