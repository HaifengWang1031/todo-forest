// Habitica connection actions: connect or replace credentials, ask for and
// carry out a disconnect, and start a manual pass. The token is read from the
// input, handed to saveCredentials and dropped: it is never kept on the panel,
// in the state or in a message. The controller owns the pass state machine and
// the form fields live in ui.habitica.

import { clearCredentials, saveCredentials, validateCredentials } from "./habitica-credentials.js";
import { spawnTask } from "../app/spawn-task.js";
import { resetHabiticaForm } from "./habitica-form.js";

export function connectHabitica(app, cx) {
  const ctl = app.habiticaController;
  const ui = app.ui.habitica;
  if (app.loading || ui.connecting || ctl.sync?.disconnecting || ctl.sync?.running) return;
  ui.habiticaFormError = null;
  const userId = app.habiticaUserInput?.value() ?? "";
  const apiToken = app.habiticaTokenInput?.value() ?? "";
  const check = validateCredentials({ userId, apiToken });
  if (!check.ok) {
    ui.habiticaFormError = check.error;
    cx?.notify();
    return;
  }
  ui.connecting = true;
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
      ui.connecting = false;
      if (ctl.sync?.closed) return;
      if (!res.ok) {
        ui.habiticaFormError = res.error;
        taskCx?.notify?.();
        return;
      }
      resetHabiticaForm(app);
      ctl.apply(res.value, { resetMeta: true });
      ctl.start(taskCx);
      taskCx?.notify?.();
    },
    () => {
      ui.connecting = false;
      ui.habiticaFormError = "io";
    },
  );
}

// Replace the saved credentials without disconnecting first: an expired token
// or a switched account does not have to go through a disconnect confirm.
export function editHabitica(app, cx) {
  const ctl = app.habiticaController;
  const ui = app.ui.habitica;
  if (app.loading || ui.connecting || ctl.sync?.running || ctl.sync?.disconnecting) return;
  ui.confirmDisconnect = false;
  ui.habiticaFormError = null;
  ui.editingHabitica = true;
  ui.habiticaFocus = "user";
  app.habiticaUserInput?.focus?.();
  cx?.notify();
}

export function cancelEditHabitica(app, cx) {
  resetHabiticaForm(app);
  cx?.notify();
}

export function requestDisconnect(app, cx) {
  const ctl = app.habiticaController;
  const ui = app.ui.habitica;
  if (app.loading || ui.connecting || ctl.sync?.disconnecting) return;
  ui.confirmDisconnect = true;
  cx?.notify();
}

export function cancelDisconnect(app, cx) {
  app.ui.habitica.confirmDisconnect = false;
  cx?.notify();
}

export function disconnectHabitica(app, cx) {
  const ctl = app.habiticaController;
  const ui = app.ui.habitica;
  ui.confirmDisconnect = false;
  if (!ctl.beginDisconnect()) return;
  cx?.notify();
  return spawnTask(
    cx,
    app,
    async (taskCx) => {
      await ctl.waitForPass();
      let res;
      try {
        res = await clearCredentials();
      } catch (e) {
        res = { ok: false, error: "io" };
      }
      ctl.endDisconnect();
      if (ctl.sync?.closed) return;
      if (!res.ok) {
        ui.habiticaFormError = "io";
        taskCx?.notify?.();
        return;
      }
      ctl.clear();
      taskCx?.notify?.();
    },
    () => {
      ctl.endDisconnect();
      ui.habiticaFormError = "io";
    },
  );
}

export function syncHabiticaNow(app, cx) {
  const ctl = app.habiticaController;
  if (app.loading || ctl.sync?.running || ctl.sync?.disconnecting) return;
  if (ctl.habitica?.status !== "ready" || !ctl.habitica.client) return;
  const blockedUntil = Number(app.state?.habitica?.blockedUntil) || 0;
  if (blockedUntil > Date.now()) return;
  ctl.start(cx);
}

export function toggleRyaCandidate(app, id, cx) {
  if (app.loading || typeof id !== "string" || !id) return;
  const rya = app.state?.habitica?.rya;
  if (!rya?.needed || !Array.isArray(rya.candidates) || !rya.candidates.some((c) => c?.id === id)) return;
  const ui = app.ui?.habitica;
  if (!ui) return;
  const checked = { ...(ui.ryaChecked ?? {}) };
  if (checked[id]) delete checked[id];
  else checked[id] = true;
  ui.ryaChecked = checked;
  cx?.notify?.();
}

// Confirm yesterday's dailies and ask the controller for one RYA pass. The
// checked ids come from the currently listed candidates, so stale selections
// never leave the panel; an empty selection starts the new day without scoring.
export function confirmRya(app, cx) {
  const ctl = app.habiticaController;
  const ui = app.ui?.habitica ?? {};
  if (app.loading || ctl.sync?.running || ctl.sync?.disconnecting) return null;
  if (ctl.habitica?.status !== "ready" || !ctl.habitica.client) return null;
  const rya = app.state?.habitica?.rya;
  if (!rya?.needed) return null;
  const blockedUntil = Number(app.state?.habitica?.blockedUntil) || 0;
  if (blockedUntil > Date.now()) return null;
  const candidates = Array.isArray(rya.candidates) ? rya.candidates : [];
  const checked = candidates.map((c) => c.id).filter((id) => ui.ryaChecked?.[id] === true);
  return ctl.start(cx, undefined, "rya", { ryaConfirm: { checked } });
}

const HABITICA_WEB_URL = "https://habitica.com/";

export function openHabiticaWeb(cx) {
  try {
    cx?.open_url?.(HABITICA_WEB_URL);
  } catch (e) {
    // The host refused to open the URL; there is no local fallback.
  }
}
