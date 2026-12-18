// Escape backs out of the innermost thing that is open: a rename first, then
// the schedule editor, then the Habitica editor, then a confirmation. The
// panel root forwards key events here.

import * as inputs from "../ui/inputs.js";
import * as habiticaActions from "../habitica/habitica-actions.js";
import { clearConfirmations } from "../actions/ui-actions.js";

export function handleKeyDown(app, event, cx) {
  if (event?.keystroke !== "escape") return;
  if (app.ui.renaming) {
    inputs.cancelRename(app);
  } else if (app.ui.editor) {
    app.ui.editor = null;
  } else if (app.ui.editingHabitica) {
    habiticaActions.cancelEditHabitica(app, cx);
    cx.stop_propagation();
    return;
  } else if (
    app.ui.confirmGiveUp ||
    app.ui.confirmClear ||
    app.ui.confirmRestore ||
    app.ui.confirmDisconnect
  ) {
    clearConfirmations(app);
  } else {
    return;
  }
  cx.stop_propagation();
  cx.notify();
}
