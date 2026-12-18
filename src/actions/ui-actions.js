// Small UI-state actions shared by the views: opening and closing the
// settings card, clearing confirmations, folding the done list, confirming a
// give-up, dismissing the done card, dismissing a banner notice, expanding a
// day and expanding the archive. Views render state; these change it.

import { resetHabiticaForm } from "../habitica/habitica-form.js";

// Every confirmation dialog closes through this helper so Escape and closing
// the settings card cannot leave a confirmation pending.
export function clearConfirmations(app) {
  app.ui.confirmGiveUp = false;
  app.ui.confirmClear = false;
  app.ui.confirmRestore = false;
  app.ui.confirmDisconnect = false;
}

// Closing the settings card drops every pending confirmation, tool result,
// Habitica edit and typed credential; nothing stale carries into the next open.
function resetSettingsUi(app) {
  clearConfirmations(app);
  app.ui.restoreMissing = false;
  app.ui.restoreError = null;
  app.ui.restoreSkipped = 0;
  app.ui.restoreSkippedFuture = 0;
  app.ui.backupDone = false;
  app.ui.backupError = null;
  resetHabiticaForm(app);
}

export function toggleSettings(app, cx) {
  const open = app.ui.showSettings;
  app.ui.showSettings = !open;
  if (open) resetSettingsUi(app);
  cx?.notify();
}

export function toggleDoneList(app, cx) {
  app.ui.showDoneList = !app.ui.showDoneList;
  cx?.notify();
}

export function askGiveUp(app, cx) {
  app.ui.confirmGiveUp = true;
  cx?.notify();
}

export function cancelGiveUp(app, cx) {
  app.ui.confirmGiveUp = false;
  cx?.notify();
}

export function dismissDoneCard(app, cx) {
  app.ui.doneCard = null;
  cx?.notify();
}

export function dismissNotice(app, cx) {
  app.notice = null;
  cx?.notify();
}

export function toggleExpandedDay(app, day, cx) {
  app.ui.expandedDay = app.ui.expandedDay === day ? null : day;
  cx?.notify();
}

export function toggleArchive(app, cx) {
  app.ui.showAllArchive = !app.ui.showAllArchive;
  cx?.notify();
}
