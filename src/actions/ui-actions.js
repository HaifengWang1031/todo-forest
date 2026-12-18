// Small UI-state actions shared by the views: clearing confirmations, folding
// the done list, confirming a give-up, dismissing the done card and a notice,
// expanding a day and the archive, toggling a schedule editor, and dropping an
// item's retained inputs and UI state. Views render state; these change it.
// Habitica and settings form state live in their own modules.

import { ITEM_INPUT_SLOTS, itemKey, itemInputKey } from "../core/item-key.js";

// Generic and settings confirmations close through this helper so Escape and
// closing the settings card cannot leave one pending. The Habitica disconnect
// prompt belongs to habitica-actions.js.
export function clearConfirmations(app) {
  app.ui.confirmGiveUp = false;
  app.ui.settings.confirmClear = false;
  app.ui.settings.confirmRestore = false;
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

export function toggleEditor(app, kind, id, cx) {
  const open = app.ui.editor?.kind === kind && app.ui.editor.id === id;
  app.ui.editor = open ? null : { kind, id };
  cx?.notify();
}

// An item is gone: deleted, or replaced by an undo or a restore. Release its
// retained inputs and clear its expanded, renaming and editor state.
export function forgetItem(app, kind, id) {
  for (const slot of ITEM_INPUT_SLOTS) {
    const key = itemInputKey(slot, kind, id);
    const st = app.inputs?.get(key);
    if (!st) continue;
    st.release();
    app.inputs.delete(key);
  }
  delete app.ui.expanded[itemKey(kind, id)];
  if (app.ui.renaming?.kind === kind && app.ui.renaming.id === id) app.ui.renaming = null;
  if (app.ui.editor?.kind === kind && app.ui.editor.id === id) app.ui.editor = null;
}
