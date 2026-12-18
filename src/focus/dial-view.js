// The idle card: a circular dial to pick the minutes, the specimen that
// minutes would grow, and the button that starts the session.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Popover } from "gpui-base";
import {
  DIAL_TICKS,
  angleForMinutes,
  clampMinutes,
  cleanSpecies,
  dialPlant,
  plantArt,
  tierForMinutes,
} from "./plant.js";
import { formatClock } from "./text.js";
import * as dial from "./dial.js";
import * as sessions from "./sessions.js";
import { setSpeciesOpen } from "../actions/species.js";
import { speciesPicker } from "../ui/views/species-view.js";
import { card, press } from "../ui/ui.js";

const D = 176;
const C = D / 2;
const R = 79;
const INNER = 138;

// The plant in the dial's dead zone opens the species popover. Pressing it
// never moves the dial, so a click can be reserved for choosing a tree. The
// trigger draws no hover plate and no tooltip: the click alone opens the grid.
function speciesTrigger(v, plant, species) {
  const { S, L } = v;
  return h_flex()
    .id("tf-species-trigger")
    .h(84)
    .w(120)
    .items_center()
    .justify_center()
    .cursor_pointer()
    .accessibility_label(L.t("dial.speciesPick", L.t("species." + species)))
    .child(svg(plantArt(plant.tier, species)).size(plant.size).flex_none().text_color(S.plant));
}

function dialCore(v, minutes) {
  const { S, L, app } = v;
  const plant = dialPlant(minutes);
  const species = cleanSpecies(app.state.settings.species);
  const focused = v.app.dialFocus?.is_focused?.() === true;
  const activeK = Math.round((minutes - 5) / 5);
  const rad = (deg) => (deg * Math.PI) / 180;
  const at = (deg, radius) => ({
    x: C + radius * Math.sin(rad(deg)),
    y: C - radius * Math.cos(rad(deg)),
  });
  const ticks = [];
  for (let k = 0; k < DIAL_TICKS; k++) {
    const pos = at(k * 10, R);
    const on = k <= activeK;
    const sz = on ? 5 : 4;
    ticks.push(
      div()
        .absolute()
        .left(pos.x - sz / 2)
        .top(pos.y - sz / 2)
        .size(sz)
        .rounded_full()
        .bg(on ? S.clock : S.ring),
    );
  }
  const kp = at(angleForMinutes(minutes), R);
  const halo = div()
    .absolute()
    .left(kp.x - 12)
    .top(kp.y - 12)
    .size(24)
    .rounded_full()
    .bg(S.selected);
  const knob = h_flex()
    .absolute()
    .left(kp.x - 9)
    .top(kp.y - 9)
    .size(18)
    .rounded_full()
    .items_center()
    .justify_center()
    .bg(S.clock)
    .border_2()
    .border_color(S.panelBg)
    .child(div().size(6).rounded_full().bg(S.panelBg));
  const inner = h_flex()
    .absolute()
    .left((D - INNER) / 2)
    .top((D - INNER) / 2)
    .size(INNER)
    .rounded_full()
    .bg(S.panelBg)
    .border_1()
    .border_color(S.cardBorder)
    .items_center()
    .justify_center()
    .child(
      v_flex()
        .items_center()
        .justify_center()
        .gap(1)
        .child(
          h_flex()
            .items_center()
            .justify_center()
            .on_mouse_down("left", (_e, c) => c.stop_propagation())
            .child(
              // top_center pins the panel's top edge to the tree box, so the
              // picker opens below the tree instead of covering it.
              Popover.new("tf-species")
                .open(app.ui.speciesOpen === true)
                .on_open_change((open, c) => setSpeciesOpen(app, open, c))
                .anchor("top_center")
                .trigger(speciesTrigger(v, plant, species))
                .content(speciesPicker(v)),
            ),
        )
        .child(div().text_size(23).font_semibold().text_color(S.clock).child(formatClock(minutes * 60000)))
        .child(div().text_size(8.5).font_medium().text_color(S.dim).child(L.t("dial.unit"))),
    );
  return div()
    .id("tf-dial")
    .accessibility_label(L.t("dial.a11y", minutes))
    .when(v.app.dialFocus, (el) => el.track_focus(v.app.dialFocus))
    .on_key_down((event, c) => dial.dialKey(v.app, event, c))
    .absolute()
    .left(8)
    .top(8)
    .size(D)
    .flex_none()
    .rounded_full()
    .bg(S.subCardBg)
    .border_1()
    .border_color(focused ? S.accent : S.cardBorder)
    .cursor_pointer()
    .on_mouse_down("left", (e, c) => {
      c.stop_propagation();
      dial.dialDown(app, e, c);
    })
    .on_window_mouse_move((e, c) => dial.dialMove(app, e, c))
    .on_window_mouse_up("left", (_e, c) => dial.dialUp(app, c))
    .children([inner, halo, ...ticks, knob]);
}

function startButton(v) {
  const { S, L, app } = v;
  return press(
    h_flex().w_full().h(40).items_center().justify_center().gap(8).rounded_full().bg(S.solid),
    "tf-start",
    (c) => sessions.startFocus(app, c),
    { hoverBg: S.solid, hoverColor: S.solidInk },
  )
    .child(svg("mods/todo-forest/icons/play.svg").size(11).flex_none().text_color(S.solidInk))
    .child(div().text_size(12.5).font_semibold().text_color(S.solidInk).child(L.t("dial.start")));
}

export function renderIdle(v) {
  const { S, L, app } = v;
  const minutes = clampMinutes(app.minutes);
  const tier = tierForMinutes(minutes);
  const dialWrap = div()
    .relative()
    .size(192)
    .flex_none()
    .child(div().absolute().left(2).top(2).size(188).rounded_full().border_1().border_dashed().border_color(S.ring))
    .child(dialCore(v, minutes));
  return card(S, { pad: 14, gap: 9 })
    .child(h_flex().w_full().justify_center().child(dialWrap))
    .child(
      h_flex()
        .w_full()
        .items_center()
        .gap(8)
        .pt(2)
        .child(div().h(1).flex_1().bg(S.cardBorder))
        .child(div().text_size(11.5).font_medium().text_color(S.text).child(L.t("dial.line", L.t("tier." + tier), minutes)))
        .child(div().h(1).flex_1().bg(S.cardBorder)),
    )
    .child(div().text_size(10).text_color(S.dim).child(L.t("dial.hint")))
    .child(startButton(v))
    .child(div().text_size(10.5).text_color(S.dim).child(L.t("dial.bindHint")));
}
