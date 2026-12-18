// Messages that sit above the cards until they are dealt with: a failed
// save, a state file that could not be read, and the last undoable change.

import { banner } from "../ui.js";
import { dismissNotice } from "../../actions/ui-actions.js";

export function renderBanners(v) {
  const { S, L, app } = v;
  const out = [];
  if (app.saveError) {
    out.push(
      banner(S, {
        id: "tf-banner-save",
        tone: "danger",
        text: L.t("banner.saveFailed", app.saveError),
        actionId: "tf-retry",
        actionText: L.t("banner.retry"),
        onAction: (c) => app.retrySave(c),
      }),
    );
  }
  if (app.notice === "corrupt") {
    out.push(
      banner(S, {
        id: "tf-banner-corrupt",
        text: L.t("banner.corrupt"),
        dismissId: "tf-notice-dismiss",
        dismissText: L.t("banner.dismiss"),
        onDismiss: (c) => dismissNotice(app, c),
      }),
    );
  }
  if (app.notice === "future") {
    out.push(
      banner(S, {
        id: "tf-banner-future",
        text: L.t("banner.future"),
        dismissId: "tf-notice-dismiss",
        dismissText: L.t("banner.dismiss"),
        onDismiss: (c) => dismissNotice(app, c),
      }),
    );
  }
  const undo = app.undo.current();
  if (undo) {
    out.push(
      banner(S, {
        id: "tf-banner-undo",
        text: undo.label,
        actionId: "tf-undo",
        actionText: L.t("banner.undoBtn"),
        onAction: (c) => app.undoLast(c),
      }),
    );
  }
  return out;
}
