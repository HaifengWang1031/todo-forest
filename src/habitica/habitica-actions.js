// Habitica connection actions: connect or replace credentials, ask for and
// carry out a disconnect, and start a manual pass. The token is read from the
// input, handed to saveCredentials and dropped: it is never kept on the panel,
// in the state or in a message.

import { clearCredentials, saveCredentials, validateCredentials } from "./habitica-credentials.js";
import { spawnTask } from "../app/spawn-task.js";
import { resetHabiticaForm } from "./habitica-form.js";

export function connectHabitica(app, cx) {
  if (app.loading || app.ui.connecting || app.sync?.disconnecting || app.sync?.running) return;
  app.ui.habiticaFormError = null;
  const userId = app.habiticaUserInput?.value() ?? "";
  const apiToken = app.habiticaTokenInput?.value() ?? "";
  const check = validateCredentials({ userId, apiToken });
  if (!check.ok) {
    app.ui.habiticaFormError = check.error;
    cx?.notify();
    return;
  }
  app.ui.connecting = true;
  cx?.notify();
  return spawnTask(
    cx,
    app,
    async (taskCx) => {
      let res;
      try {
        res = await saveCredentials(check.value);
      } catch (e) {
        res = { ok: false, error: "io" };
      }
      app.ui.connecting = false;
      if (app.sync?.closed) return;
      if (!res.ok) {
        app.ui.habiticaFormError = res.error;
        taskCx?.notify?.();
        return;
      }
      resetHabiticaForm(app);
      app.applyHabiticaCredentials(res.value, { resetMeta: true });
      app.startSync(taskCx);
      taskCx?.notify?.();
    },
    () => {
      app.ui.connecting = false;
      app.ui.habiticaFormError = "io";
    },
  );
}

// Replace the saved credentials without disconnecting first: an expired token
// or a switched account does not have to go through a disconnect confirm.
export function editHabitica(app, cx) {
  if (app.loading || app.ui.connecting || app.sync?.running || app.sync?.disconnecting) return;
  app.ui.confirmDisconnect = false;
  app.ui.habiticaFormError = null;
  app.ui.editingHabitica = true;
  app.ui.habiticaFocus = "user";
  app.habiticaUserInput?.focus?.();
  cx?.notify();
}

export function cancelEditHabitica(app, cx) {
  resetHabiticaForm(app);
  cx?.notify();
}

export function requestDisconnect(app, cx) {
  if (app.loading || app.ui.connecting || app.sync?.disconnecting) return;
  app.ui.confirmDisconnect = true;
  cx?.notify();
}

export function cancelDisconnect(app, cx) {
  app.ui.confirmDisconnect = false;
  cx?.notify();
}

export function disconnectHabitica(app, cx) {
  app.ui.confirmDisconnect = false;
  if (!app.beginDisconnect?.()) return;
  cx?.notify();
  return spawnTask(
    cx,
    app,
    async (taskCx) => {
      await app.waitForPass?.();
      let res;
      try {
        res = await clearCredentials();
      } catch (e) {
        res = { ok: false, error: "io" };
      }
      app.endDisconnect?.();
      if (app.sync?.closed) return;
      if (!res.ok) {
        app.ui.habiticaFormError = "io";
        taskCx?.notify?.();
        return;
      }
      app.clearHabiticaCredentials();
      taskCx?.notify?.();
    },
    () => {
      app.endDisconnect?.();
      app.ui.habiticaFormError = "io";
    },
  );
}

export function syncHabiticaNow(app, cx) {
  if (app.loading || app.sync?.running || app.sync?.disconnecting) return;
  if (app.habitica?.status !== "ready" || !app.habitica.client) return;
  const blockedUntil = Number(app.state?.habitica?.blockedUntil) || 0;
  if (blockedUntil > Date.now()) return;
  app.startSync(cx);
}
