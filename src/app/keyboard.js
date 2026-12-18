// Escape backs out of the innermost thing that is open: a rename first, then
// the schedule editor, then the Habitica editor, then a confirmation. The
// panel root forwards key events here.

import * as inputs from "../tasks/inputs.js";
import * as habiticaActions from "../habitica/habitica-actions.js";
import { clearConfirmations } from "../actions/ui-actions.js";

export function handleKeyDown(app, event, cx) {
  if (event?.keystroke !== "escape") return;
  const ui = app.ui;
  if (ui.speciesOpen) {
    ui.speciesOpen = false;
  } else if (ui.renaming) {
    inputs.cancelRename(app);
  } else if (ui.editor) {
    ui.editor = null;
  } else if (ui.habitica.editingHabitica) {
    habiticaActions.cancelEditHabitica(app, cx);
    cx.stop_propagation();
    return;
  } else if (
    ui.confirmGiveUp ||
    ui.settings.confirmClear ||
    ui.settings.confirmRestore ||
    ui.habitica.confirmDisconnect
  ) {
    clearConfirmations(app);
    if (ui.habitica.confirmDisconnect) habiticaActions.cancelDisconnect(app);
  } else {
    return;
  }
  cx.stop_propagation();
  cx.notify();
}
