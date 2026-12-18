import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, layout, nextCommand, run, setShared, shared, theme } from "herdr";
import { createStrings } from "../strings/strings.js";
import { runCommands } from "./commands.js";
import { press } from "../ui/ui.js";
import { COMPLETE_REQUEST_KEY, FOCUS_PANEL, LANG_KEY } from "./shared-keys.js";

export function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const hit = findNode(child, id);
    if (hit) return hit;
  }
  return null;
}

export function focusPanelOpen() {
  const node = findNode(layout(), FOCUS_PANEL);
  return !!node && !node.hidden;
}

function sharedLang() {
  try {
    const v = shared(LANG_KEY);
    return v === "en" || v === "zh" ? v : "zh";
  } catch (e) {
    return "zh";
  }
}

// The tab-bar button that shows and hides the right-side panel, lit while open.
// It stays visible while the panel is hidden, so mod commands that only reach
// a visible copy (the completion toast's action) are handed to the panel
// through shared state instead of being dropped.
export default class Toggle {
  init(cx) {
    if (checking()) return;
    runCommands(cx, nextCommand, {
      "complete-pending": () => {
        setShared(
          COMPLETE_REQUEST_KEY,
          Date.now().toString(36) + ":" + Math.random().toString(36).slice(2, 8),
        );
      },
    });
  }

  render() {
    const t = theme();
    const open = focusPanelOpen();
    const L = createStrings(sharedLang());
    return h_flex()
      .size_full()
      .pr(9)
      .items_center()
      .justify_end()
      .bg(t.chrome)
      .border_b_1()
      .border_color(t.border)
      .child(
        press(
          h_flex()
            .h(26)
            .px(8)
            .gap(5)
            .items_center()
            .rounded(6)
            .text_size(12)
            .bg(open ? t.selected : t.chrome)
            .text_color(open ? t.foreground : t.muted),
          "tf-toggle",
          () => run("layout.toggle", { id: FOCUS_PANEL }),
          { hoverBg: t.hover, hoverColor: t.foreground },
        )
          .child(svg("mods/todo-forest/icons/sprout.svg").size(15).flex_none())
          .child(div().child(L.t("toggle.label"))),
      );
  }
}
