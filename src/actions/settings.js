// Settings domain actions: the interruption rule, sound, hidden dailies,
// language, the periodic sync period and the settings card itself. Data tools
// and Habitica connection actions live in their own modules.

import { cleanPeriodHours } from "../habitica/sync-period.js";
import { resetHabiticaForm } from "../habitica/habitica-form.js";
import * as inputs from "../tasks/inputs.js";
import { clearConfirmations } from "./ui-actions.js";

// The settings card's own UI state. The embedded Habitica section keeps its
// fields in ui.habitica (habitica-form.js).
export function defaultSettingsUi() {
  return {
    showSettings: false,
    confirmClear: false,
    confirmRestore: false,
    restoreMissing: false,
    restoreSkipped: 0,
    restoreSkippedFuture: 0,
    restoreError: null,
    backupDone: false,
    backupError: null,
  };
}

// Closing the settings card drops every pending confirmation, data-tool result
// and the Habitica editor with its typed credentials; nothing stale carries
// into the next open.
function resetSettingsUi(app) {
  clearConfirmations(app);
  const ui = app.ui.settings;
  ui.restoreMissing = false;
  ui.restoreError = null;
  ui.restoreSkipped = 0;
  ui.restoreSkippedFuture = 0;
  ui.backupDone = false;
  ui.backupError = null;
  resetHabiticaForm(app);
}

export function toggleSettings(app, cx) {
  const open = app.ui.settings.showSettings;
  app.ui.settings.showSettings = !open;
  if (open) resetSettingsUi(app);
  cx?.notify();
}

export function setMode(app, mode, cx) {
  if (app.state.settings.mode === mode) return;
  app.state.settings.mode = mode;
  app.commit(cx);
}

export function toggleSound(app, cx) {
  app.state.settings.sound = !app.state.settings.sound;
  app.commit(cx);
}

export function toggleHideNotDue(app, cx) {
  app.state.settings.hideNotDue = !app.state.settings.hideNotDue;
  app.commit(cx);
}

export function setLang(app, lang, cx) {
  if (app.state.settings.lang === lang) return;
  app.state.settings.lang = lang;
  inputs.rebuildInputs(app);
  app.publishLang();
  app.commit(cx);
}

// The periodic Habitica sync period, in hours (default 24, bounds in
// sync-period.js). Refresh the planner so a shorter period can run right away.
export function setSyncPeriodHours(app, hours, cx) {
  const next = cleanPeriodHours(hours);
  if (app.state.settings.syncPeriodHours === next) return;
  app.state.settings.syncPeriodHours = next;
  app.commit(cx);
  app.autoSync?.refresh?.();
}
