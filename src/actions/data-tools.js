// Data tools: manual backup, restore, clearing history and the confirmation
// states those actions walk through.

import { spawnTask } from "../app/spawn-task.js";

export function askRestore(app, cx) {
  app.ui.confirmRestore = true;
  app.ui.restoreMissing = false;
  app.ui.restoreError = null;
  app.ui.restoreSkipped = 0;
  app.ui.restoreSkippedFuture = 0;
  cx?.notify();
}

export function cancelRestore(app, cx) {
  app.ui.confirmRestore = false;
  cx?.notify();
}

export function askClear(app, cx) {
  app.ui.confirmClear = true;
  cx?.notify();
}

export function cancelClear(app, cx) {
  app.ui.confirmClear = false;
  cx?.notify();
}

export function clearHistory(app, cx) {
  app.ui.confirmClear = false;
  app.ui.expandedDay = null;
  app.ui.doneCard = null;
  app.mutate(
    app.strings().t("undo.clearedHistory"),
    () => {
      app.state.sessions = [];
      app.state.archive = [];
      app.state.streak = { current: 0, longest: 0, lastDay: null };
      app.state.totals = { trees: 0, withered: 0, minutes: 0 };
    },
    cx,
  );
}

export function backupNow(app, cx) {
  app.ui.backupDone = false;
  app.ui.backupError = null;
  return spawnTask(
    cx,
    app,
    async (taskCx) => {
      try {
        await app.store.backup();
        app.ui.backupDone = true;
      } catch (e) {
        app.ui.backupError = app.strings().t("set.backupFailed", String(e?.message ?? e));
      }
      taskCx?.notify?.();
    },
    () => {
      app.ui.backupError = app.strings().t("set.backupUnavailable");
    },
  );
}

// Replace the live state with the newest manual backup. The state before the
// restore goes on the undo stack, so a mistaken restore can be taken back.
export function restoreLatest(app, cx) {
  app.ui.confirmRestore = false;
  app.ui.restoreMissing = false;
  app.ui.restoreError = null;
  app.ui.restoreSkipped = 0;
  app.ui.restoreSkippedFuture = 0;
  return spawnTask(
    cx,
    app,
    async (taskCx) => {
      let restored = null;
      let failed = false;
      try {
        restored = await app.store.restoreLatest();
      } catch (e) {
        restored = null;
        failed = true;
      }
      app.ui.restoreSkipped = app.store.lastRestoreInfo?.skipped ?? 0;
      app.ui.restoreSkippedFuture = app.store.lastRestoreInfo?.skippedFuture ?? 0;
      if (failed) {
        app.ui.restoreError = app.strings().t("set.restoreUnavailable");
        taskCx?.notify?.();
        return;
      }
      if (!restored) {
        app.ui.restoreMissing = true;
        taskCx?.notify?.();
        return;
      }
      const label = app.strings().t("undo.restored");
      app.undo.push(app.state, label);
      app.adoptState(restored);
      app.commit(taskCx);
      app.scheduleUndoExpiry();
    },
    () => {
      app.ui.restoreError = app.strings().t("set.restoreUnavailable");
    },
  );
}
