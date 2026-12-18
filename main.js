import { View } from "gpui-kit";
import { props } from "herdr";
import Toggle from "./src/app/toggle.js";
import Panel from "./src/app/panel.js";

export default class TodoForest extends View {
  init(initial, cx) {
    const p = { ...(initial || {}), ...(props() || {}) };
    this.view = p.role === "toggle" ? new Toggle() : new Panel();
    this.view.init(cx);
  }

  render(cx) {
    return this.view.render(cx);
  }

  async close(cx) {
    if (this.view.close) await this.view.close(cx);
  }
}
