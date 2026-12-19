// The panel's rendered tree: build the theme and per-repaint view context,
// then assemble the header, banners, cards and scroll area. Views stay pure
// renderers; this module only decides what is shown and forwards key events.

import { v_flex } from "gpui-base";
import { theme } from "herdr";
import { buildTheme } from "../ui/theme.js";
import { dayOf } from "../focus/text.js";
import { renderHeader } from "../ui/views/header-view.js";
import { renderIdle } from "../focus/dial-view.js";
import { renderBreak, renderDone, renderFocus } from "../ui/views/session-view.js";
import { renderTodos } from "../tasks/todo-view.js";
import { renderDailies } from "../tasks/daily-view.js";
import { renderArchive, renderStatsLine, renderTodayForest, renderWeek } from "../focus/forest-view.js";
import { renderSettings } from "../ui/views/settings-view.js";
import { renderBanners } from "../ui/views/banner-view.js";
import { renderRyaCard } from "../habitica/habitica-view.js";
import { handleKeyDown } from "./keyboard.js";

export function renderPanel(app, cx) {
  const S = buildTheme(theme());
  const now = Date.now();
  const v = { app, S, L: app.strings(), cx, now, today: dayOf(now) };
  const active = app.state.active;
  const body = [...renderBanners(v)];
  const ryaCard = renderRyaCard(v);
  if (ryaCard) body.push(ryaCard);
  if (app.ui.settings.showSettings) body.push(renderSettings(v));
  if (active?.kind === "focus") body.push(renderFocus(v, active));
  else if (active?.kind === "break") body.push(renderBreak(v, active));
  else if (app.ui.doneCard) body.push(renderDone(v));
  else body.push(renderIdle(v));
  body.push(renderTodos(v), renderDailies(v), renderTodayForest(v), renderWeek(v));
  const archive = renderArchive(v);
  if (archive) body.push(archive);
  body.push(renderStatsLine(v));
  return v_flex()
    .id("tf-root")
    .size_full()
    .min_h(0)
    .bg(S.panelBg)
    .text_color(S.text)
    .text_size(12.5)
    .on_key_down((event, c) => handleKeyDown(app, event, c))
    .child(renderHeader(v))
    .child(
      v_flex()
        .id("tf-scroll")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .mode("hover")
        .px(11)
        .pt(10)
        .pb(16)
        .gap(14)
        .children(body),
    );
}
