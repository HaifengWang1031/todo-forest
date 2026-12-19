// The daily card: Habitica-style repeating tasks, checked off once per local
// day. Each row carries its schedule as a chip; the chip opens an inline
// editor for the repeat rule, the start date, the order and the pause.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { REPEAT_FREQS, normalizeRepeat } from "../focus/recurrence.js";
import { dailyVisible } from "../focus/derive.js";
import { scheduleSummary, scheduleText } from "../strings/strings.js";
import { ryaBlocksDaily } from "../habitica/habitica-rya.js";
import * as dailies from "./dailies.js";
import * as inputs from "./inputs.js";
import { toggleEditor } from "../actions/ui-actions.js";
import {
  GLYPH,
  SIZE,
  badge,
  card,
  checkBox,
  chip,
  iconButton,
  inputRow,
  press,
  sectionHead,
  segment,
  stepper,
  subCard,
} from "../ui/ui.js";
import { itemDetails, itemTitle, renameField } from "./item-view.js";
import { itemKey } from "../core/item-key.js";

function weekdayButton(v, d, index, on) {
  const { S, L, app } = v;
  return press(
    h_flex()
      .size(SIZE.day)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(6)
      .bg(on ? S.accent : S.inputBg)
      .border_1()
      .border_color(on ? S.accent : S.inputBorder),
    "tf-dday-" + d.id + "-" + index,
    (c) => dailies.toggleDailyWeekday(app, d.id, index, c),
    { hoverBg: on ? S.accent : S.hover, hoverColor: on ? S.accentInk : S.text },
  )
    .accessibility_label(L.weekdays[index])
    .child(div().text_size(11).text_color(on ? S.accentInk : S.muted).child(L.weekdays[index]));
}

export function renderDailyEditor(v, row) {
  const { S, L, app } = v;
  const d = row.daily;
  const rep = normalizeRepeat(d.repeat);
  const label = (text) => div().w(52).flex_none().text_size(10.5).text_color(S.dim).child(text);
  const note = (text) => div().text_size(10.5).text_color(S.dim).child(text);
  const el = subCard(S).id("tf-deditor-" + d.id);
  el.child(
    h_flex()
      .w_full()
      .items_center()
      .gap(6)
      .child(label(L.t("ed.freq")))
      .children(
        REPEAT_FREQS.map((freq) =>
          segment(S, {
            id: "tf-dfreq-" + d.id + "-" + freq,
            text: L.t("ed.freq." + freq),
            active: rep.freq === freq,
            onClick: (c) => dailies.setDailyFreq(app, d.id, freq, c),
          }),
        ),
      ),
  );
  el.child(
    h_flex()
      .w_full()
      .items_center()
      .gap(6)
      .child(label(L.t("ed.every")))
      .child(note(L.t("ed.everyPre")))
      .child(
        stepper(S, {
          idDec: "tf-devery-dec-" + d.id,
          idInc: "tf-devery-inc-" + d.id,
          value: rep.every,
          onDec: (c) => dailies.stepDailyEvery(app, d.id, -1, c),
          onInc: (c) => dailies.stepDailyEvery(app, d.id, 1, c),
          labelDec: L.t("a11y.dec", L.t("ed.every")),
          labelInc: L.t("a11y.inc", L.t("ed.every")),
        }),
      )
      .child(note(L.t("ed.everyPost." + rep.freq))),
  );
  if (rep.freq === "weekly") {
    el.child(
      h_flex()
        .w_full()
        .items_center()
        .gap(4)
        .child(label(L.t("ed.days")))
        .children(rep.days.map((on, i) => weekdayButton(v, d, i, on))),
    );
  }
  if (rep.freq === "monthly") {
    el.child(
      h_flex()
        .w_full()
        .items_center()
        .gap(6)
        .child(label(L.t("ed.monthDay")))
        .child(note(L.t("ed.monthDayPre")))
        .child(
          stepper(S, {
            idDec: "tf-dmday-dec-" + d.id,
            idInc: "tf-dmday-inc-" + d.id,
            value: rep.monthDay,
            onDec: (c) => dailies.stepDailyMonthDay(app, d.id, -1, c),
            onInc: (c) => dailies.stepDailyMonthDay(app, d.id, 1, c),
            labelDec: L.t("a11y.dec", L.t("ed.monthDay")),
            labelInc: L.t("a11y.inc", L.t("ed.monthDay")),
          }),
        )
        .child(note(L.t("ed.monthDayPost"))),
    );
  }
  el.child(
    h_flex()
      .w_full()
      .items_center()
      .gap(6)
      .child(label(L.t("ed.start")))
      .child(
        stepper(S, {
          idDec: "tf-dstart-dec-" + d.id,
          idInc: "tf-dstart-inc-" + d.id,
          value: d.startDate,
          width: 76,
          onDec: (c) => dailies.shiftDailyStart(app, d.id, -1, c),
          onInc: (c) => dailies.shiftDailyStart(app, d.id, 1, c),
          labelDec: L.t("a11y.dec", L.t("ed.start")),
          labelInc: L.t("a11y.inc", L.t("ed.start")),
        }),
      )
      .child(
        chip(S, {
          id: "tf-dstart-today-" + d.id,
          text: L.t("ed.startToday"),
          onClick: (c) => dailies.resetDailyStart(app, d.id, c),
        }),
      ),
  );
  el.child(
    h_flex()
      .w_full()
      .items_start()
      .justify_between()
      .gap(8)
      .child(
        div()
          .flex_1()
          .min_w(0)
          .text_size(10.3)
          .text_color(S.dim)
          .child(scheduleSummary(d, row.spec, L)),
      )
      .child(
        h_flex()
          .flex_none()
          .items_center()
          .gap(2)
          .child(
            iconButton(S, {
              id: "tf-dup-" + d.id,
              glyph: GLYPH.up,
              tip: L.t("ed.up"),
              onClick: (c) => dailies.moveDaily(app, d.id, -1, c),
            }),
          )
          .child(
            iconButton(S, {
              id: "tf-ddown-" + d.id,
              glyph: GLYPH.down,
              tip: L.t("ed.down"),
              onClick: (c) => dailies.moveDaily(app, d.id, 1, c),
            }),
          )
          .child(
            chip(S, {
              id: "tf-dpause-" + d.id,
              text: L.t(row.paused ? "ed.resume" : "ed.pause"),
              tip: L.t(row.paused ? "daily.tipResume" : "daily.tipPause"),
              active: row.paused,
              onClick: (c) => dailies.setDailyPaused(app, d.id, !row.paused, c),
            }),
          )
          .child(
            chip(S, {
              id: "tf-dedit-close-" + d.id,
              text: L.t("ed.close"),
              onClick: (c) => toggleEditor(app, "daily", d.id, c),
            }),
          ),
      ),
  );
  return el;
}

function dailyRow(v, row) {
  const { S, L, app } = v;
  const d = row.daily;
  const editing = app.ui.editor?.kind === "daily" && app.ui.editor.id === d.id;
  const renaming = app.ui.renaming?.kind === "daily" && app.ui.renaming.id === d.id;
  const expanded = !!app.ui.expanded[itemKey("daily", d.id)];
  const locked = ryaBlocksDaily(app.state, d, app.habiticaController?.habitica?.status === "ready");
  const sub = d.sub ?? [];
  const line = h_flex()
    .id("tf-daily-" + d.id)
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
        id: "tf-dcheck-" + d.id,
        checked: row.done,
        disabled: !row.due || locked,
        label: d.text,
        onToggle: (c) => dailies.toggleDaily(app, d.id, c),
      }),
    )
    .child(renaming ? renameField(v, "daily", d) : itemTitle(v, "daily", d, row.done || !row.due));
  if (!renaming && sub.length > 0) {
    line.child(
      div().flex_none().text_size(10.2).text_color(S.dim).child(L.t("todo.subProgress", row.subDone.length, sub.length)),
    );
  }
  if (row.paused) line.child(badge(S, L.t("daily.paused")));
  else if (!row.due) line.child(badge(S, L.t("daily.notDue"), L.t("daily.tipNotDue")));
  else if (row.streak > 0) line.child(badge(S, L.t("daily.streak", row.streak), L.t("daily.tipStreak")));
  if (locked) line.child(badge(S, L.t("habitica.ryaPendingBadge"), L.t("habitica.ryaPendingTip")));
  if (!renaming && d.habiticaDetached === true) line.child(badge(S, L.t("habitica.localOnly")));
  line.child(
    chip(S, {
      id: "tf-dedit-" + d.id,
      text: scheduleText(row.spec, L),
      tip: L.t("daily.tipSchedule"),
      active: editing,
      onClick: (c) => toggleEditor(app, "daily", d.id, c),
    }),
  );
  line.child(
    iconButton(S, {
      id: "tf-dexpand-" + d.id,
      glyph: expanded ? GLYPH.collapse : GLYPH.expand,
      tip: L.t(expanded ? "daily.tipCollapse" : "daily.tipExpand"),
      active: expanded,
      onClick: (c) => inputs.toggleExpand(app, "daily", d.id, c),
    }),
  );
  line.child(
    iconButton(S, {
      id: "tf-ddel-" + d.id,
      glyph: GLYPH.del,
      tip: L.t("daily.tipDelete"),
      onClick: (c) => dailies.deleteDaily(app, d.id, c),
    }),
  );
  const out = v_flex().w_full().gap(4).child(line);
  if (expanded) out.child(itemDetails(v, "daily", d, row));
  if (editing) out.child(renderDailyEditor(v, row));
  return out;
}

export function renderDailies(v) {
  const { S, L, app } = v;
  const st = app.state;
  const rows = app.dailyRows(v.today);
  const visible = rows.filter((r) => dailyVisible(r, st.settings.hideNotDue));
  const ryaReady = app.habiticaController?.habitica?.status === "ready";
  const pending = rows.filter((r) => ryaBlocksDaily(st, r.daily, ryaReady));
  const pendingIds = new Set(pending.map((r) => r.daily.id));
  const counted = rows.filter((r) => !pendingIds.has(r.daily.id));
  const due = counted.filter((r) => r.due);
  const doneCount = due.filter((r) => r.done).length;
  const right =
    st.dailies.length > 0
      ? [
          L.t("daily.today", doneCount, due.length),
          pending.length > 0 ? L.t("habitica.ryaCount", pending.length) : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : null;
  const el = card(S)
    .child(sectionHead(S, L.t("daily.title"), right))
    .child(inputRow(S, app.dailyInput, { id: "tf-daily-input" }));
  if (st.dailies.length === 0) el.child(div().text_size(11).text_color(S.dim).px(4).child(L.t("daily.empty")));
  el.children(visible.map((r) => dailyRow(v, r)));
  return el;
}
