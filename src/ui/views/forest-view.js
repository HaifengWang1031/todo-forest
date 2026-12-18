// The forest side of the panel: what grew today, the last seven days with
// one day's detail, the monthly archive of older days, and the totals line.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { TIERS, plantArtForTier, tierForMinutes, tierSize } from "../../core/timer.js";
import { displayStreak, lastDays } from "../../core/stats.js";
import { formatMinutes, timeOfDay, weekdayLabel } from "../../strings/strings.js";
import { GLYPH, card, line, linkButton, press, sectionHead } from "../ui.js";
import { toggleArchive, toggleExpandedDay } from "../../actions/ui-actions.js";

const ART = "mods/todo-forest/art/";
const tierKeyOf = (s) => (s.tier && TIERS[s.tier] ? s.tier : tierForMinutes(s.plannedMinutes));

function forestCount(L, grown, minutes) {
  return L.t(grown === 1 ? "forest.countOne" : "forest.count", grown, formatMinutes(minutes, L));
}

function plant(s, S) {
  const key = tierKeyOf(s);
  if (s.result === "withered") {
    return svg(ART + "plant-withered.svg")
      .size(Math.max(26, tierSize(key) - 12))
      .flex_none()
      .text_color(S.dim);
  }
  return svg(plantArtForTier(key)).size(tierSize(key)).flex_none().text_color(S.plant);
}

export function renderTodayForest(v) {
  const { S, L, app } = v;
  const day = app.sessionsOn(v.today);
  const grown = day.filter((s) => s.result === "grown");
  const minutes = grown.reduce((n, s) => n + (s.minutes || 0), 0);
  const el = card(S, { gap: 6 }).child(
    sectionHead(S, L.t("forest.title"), day.length > 0 ? forestCount(L, grown.length, minutes) : null),
  );
  if (day.length === 0) return el.child(line(S, L.t("forest.empty")).pt(2));
  return el.child(
    h_flex()
      .w_full()
      .flex_wrap()
      .items_end()
      .gap(6)
      .pt(2)
      .children(day.map((s) => plant(s, S))),
  );
}

function dayDetail(v, day) {
  const { S, L, app } = v;
  const list = app.sessionsOn(day);
  const sum = app.daySummary(day);
  const head = h_flex()
    .w_full()
    .items_center()
    .justify_between()
    .child(
      div()
        .text_size(11)
        .text_color(S.muted)
        .child(sum.withered > 0 ? L.t("week.headWithered", day, sum.grown, sum.withered) : L.t("week.head", day, sum.grown)),
    )
    .child(div().text_size(10.5).text_color(S.dim).child(formatMinutes(sum.minutes, L)));
  const rows =
    list.length === 0
      ? [line(S, L.t("week.empty"))]
      : list.map((s) => {
          const grown = s.result === "grown";
          return h_flex()
            .w_full()
            .items_center()
            .gap(6)
            .child(div().w(52).flex_none().text_size(10.5).text_color(S.dim).child(timeOfDay(s.endedAt, L)))
            .child(div().size(6).rounded_full().flex_none().bg(grown ? S.accent : S.dim))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(11.5)
                .text_color(grown ? S.text : S.dim)
                .child(s.todoText || L.t("week.untitled")),
            )
            .child(
              div()
                .flex_none()
                .text_size(10.5)
                .text_color(grown ? S.accent : S.dim)
                .child(grown ? "+" + s.minutes + " " + L.t("dial.unit") : L.t("week.withered")),
            );
        });
  return v_flex()
    .w_full()
    .gap(5)
    .rounded(8)
    .bg(S.subCardBg)
    .border_1()
    .border_color(S.subCardBorder)
    .p(8)
    .child(head)
    .children(rows);
}

export function renderWeek(v) {
  const { S, L, app } = v;
  const open = app.ui.expandedDay;
  const cells = lastDays(v.today, 7).map((day) => {
    const sum = app.daySummary(day);
    const isToday = day === v.today;
    const isOpen = open === day;
    return press(
      v_flex()
        .flex_1()
        .min_w(0)
        .items_center()
        .py(6)
        .gap(2)
        .rounded(7)
        .bg(isOpen ? S.selected : S.inputBg)
        .border_1()
        .border_color(isOpen ? S.selectedBorder : isToday ? S.accent : S.cardBorder),
      "tf-day-" + day,
      (c) => toggleExpandedDay(app, day, c),
    )
      .child(div().text_size(9.5).text_color(isToday ? S.text : S.dim).child(weekdayLabel(day, v.today, L)))
      .child(
        h_flex()
          .items_center()
          .gap(2)
          .child(
            div()
              .text_size(12.5)
              .font_semibold()
              .text_color(sum.grown > 0 ? S.accent : S.dim)
              .child(String(sum.grown)),
          )
          .when(sum.withered > 0, (el) => el.child(div().size(4).rounded_full().bg(S.dim))),
      )
      .child(
        div()
          .text_size(9.5)
          .text_color(S.dim)
          .child(
            sum.minutes > 0
              ? sum.minutes + " " + L.t("dial.unit")
              : sum.withered > 0
                ? L.t("week.cellWithered")
                : GLYPH.dot,
          ),
      );
  });
  const el = card(S, { gap: 6 })
    .child(sectionHead(S, L.t("week.title"), null))
    .child(h_flex().w_full().gap(4).children(cells));
  return open ? el.child(dayDetail(v, open)) : el;
}

// Days older than the detail window, kept as monthly totals by store.js. The
// card shows the newest six months and can expand to every recorded month.
export function renderArchive(v) {
  const { S, L, app } = v;
  const rows = app.state.archive ?? [];
  if (!rows.length) return null;
  const limit = 6;
  const showAll = app.ui.showAllArchive === true;
  const shown = showAll ? rows : rows.slice(-limit);
  const el = card(S, { gap: 5 })
    .child(sectionHead(S, L.t("archive.title"), null))
    .children(
      shown
        .slice()
        .reverse()
        .map((r) =>
          h_flex()
            .w_full()
            .items_center()
            .justify_between()
            .child(div().text_size(11).text_color(S.muted).child(r.month))
            .child(
              div()
                .text_size(10.5)
                .text_color(S.dim)
                .child(
                  forestCount(L, r.grown, r.minutes) +
                    (r.withered > 0 ? " · " + L.t("week.withered") + " " + r.withered : ""),
                ),
            ),
        ),
    );
  if (rows.length > limit) {
    el.child(
      h_flex()
        .w_full()
        .justify_center()
        .child(
          linkButton(S, {
            id: "tf-archive-toggle",
            text: L.t(showAll ? "archive.showLess" : "archive.showAll", rows.length),
            onClick: (c) => toggleArchive(app, c),
          }),
        ),
    );
  }
  return el;
}

export function renderStatsLine(v) {
  const { S, L, app } = v;
  const st = app.state;
  const totals = st.totals ?? { trees: 0, minutes: 0 };
  const dot = () => div().text_size(10).text_color(S.dim).child(GLYPH.dot);
  return h_flex()
    .w_full()
    .flex_wrap()
    .gap(4)
    .items_center()
    .justify_center()
    .rounded_full()
    .bg(S.subCardBg)
    .border_1()
    .border_color(S.subCardBorder)
    .px(10)
    .py(7)
    .text_size(10.5)
    .text_color(S.dim)
    .child(div().text_color(S.muted).child(L.t("stats.streak", displayStreak(st.streak, v.today))))
    .child(dot())
    .child(div().child(L.t("stats.longest", st.streak?.longest ?? 0)))
    .child(dot())
    .child(div().child(L.t(totals.trees === 1 ? "stats.totalOne" : "stats.total", totals.trees)))
    .child(dot())
    .child(div().child(formatMinutes(totals.minutes, L)));
}
