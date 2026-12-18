// The species picker content: a compact four-column grid of tree drawings
// and names, shown in the popover anchored below the plant in the dial.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { SPECIES_IDS, cleanSpecies, plantArt } from "../../focus/plant.js";
import { chooseSpecies } from "../../actions/species.js";
import { press, sectionHead } from "../ui.js";

function tile(v, id, selected) {
  const { S, L, app } = v;
  return press(
    v_flex()
      .w(68)
      .flex_none()
      .items_center()
      .gap(3)
      .rounded(9)
      .border_1()
      .border_color(selected ? S.accent : S.cardBorder)
      .bg(selected ? S.selected : S.cardBg)
      .py(4)
      .px(2),
    "tf-species-" + id,
    (c) => chooseSpecies(app, id, c),
    { hoverBg: S.hover, hoverColor: S.text },
  )
    .accessibility_label(L.t("species." + id))
    .child(svg(plantArt("tree", id)).size(32).flex_none().text_color(S.plant))
    .child(
      div()
        .w_full()
        .min_w(0)
        .truncate()
        .text_center()
        .text_size(9.5)
        .text_color(selected ? S.text : S.muted)
        .child(L.t("species." + id)),
    );
}

export function speciesPicker(v) {
  const { S, L, app } = v;
  const current = cleanSpecies(app.state.settings.species);
  return v_flex()
    .id("tf-species-panel")
    .w(312)
    .gap(8)
    .rounded(12)
    .bg(S.panelBg)
    .border_1()
    .border_color(S.cardBorder)
    .p(10)
    .child(sectionHead(S, L.t("dial.speciesTitle")))
    .child(
      h_flex()
        .w_full()
        .flex_wrap()
        .gap(6)
        .children(SPECIES_IDS.map((id) => tile(v, id, id === current))),
    );
}
