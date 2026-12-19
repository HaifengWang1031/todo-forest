// Habitica sync controller: owns the connection state, the account-level sync
// metadata and one pass's lifecycle. Loading saved credentials, attaching the
// client, clearing it on disconnect, the disconnect/close transitions and the
// pass state machine all live here, so actions never write sync.* directly.

import { loadCredentials, maskUserId } from "./habitica-credentials.js";
import { createHabiticaClient } from "./habitica-client.js";
import { defaultSyncState } from "./sync-state.js";
import { resetHabiticaForm } from "./habitica-form.js";
import { MANUAL_BUDGET, syncHabitica } from "./habitica-sync.js";

export function createHabiticaController(app) {
  const ctl = {
    habitica: { status: "loading", client: null, maskedId: "", loadError: null },
    sync: {
      running: false,
      promise: null,
      finished: 0,
      disconnecting: false,
      closed: false,
      lastSummary: null,
      taskCx: null,
    },

    async load() {
      let res;
      try {
        res = await loadCredentials();
      } catch (e) {
        res = { ok: false, error: "io" };
      }
      if (ctl.sync.closed) return;
      if (res.ok) {
        ctl.apply(res.value);
        return;
      }
      const status = res.error === "missing" ? "missing" : res.error === "unreadable" ? "unreadable" : "io";
      ctl.habitica = { status, client: null, maskedId: "", loadError: res.error };
    },

    // Reset the account-level sync metadata: a new account (or a fresh
    // credential entry) starts with no last sync time, no stale partial note,
    // no tombstones and no cached timezone. Loading saved credentials keeps
    // these values, because they belong to the account still connected.
    resetAccountMeta() {
      const h = app.state?.habitica;
      if (!h) return;
      const fresh = defaultSyncState();
      h.lastSyncAt = fresh.lastSyncAt;
      h.lastError = fresh.lastError;
      h.blockedUntil = fresh.blockedUntil;
      h.timezoneOffset = fresh.timezoneOffset;
      h.ignored = fresh.ignored;
      h.rya = fresh.rya;
      if (app.ui?.habitica) app.ui.habitica.ryaChecked = {};
      ctl.sync.lastSummary = null;
    },

    // The client keeps the token in its closure; only the masked user id stays
    // on the panel for the settings card. Loading saved credentials keeps the
    // persisted sync state (last sync, last error, blocked window, timezone,
    // tombstones); a fresh connection clears it because the user just supplied
    // the credentials again.
    apply(value, { resetMeta = false } = {}) {
      // The host timer bounds every HTTP request so a hanging fetch cannot keep
      // the sync pass alive forever or block a disconnect. The running task's
      // AsyncContext is preferred: a click handler's Context expires after it
      // returns.
      const timerCx = () => ctl.sync?.taskCx ?? app.cx;
      const after = timerCx()?.timer?.after ? (ms, fn) => timerCx().timer.after(ms, fn) : null;
      ctl.habitica = {
        status: "ready",
        client: createHabiticaClient({ ...value, after }),
        maskedId: maskUserId(value.userId),
        loadError: null,
      };
      if (resetMeta) ctl.resetAccountMeta();
      app.autoSync?.resume?.();
    },

    clear() {
      ctl.habitica = { status: "missing", client: null, maskedId: "", loadError: null };
      ctl.sync.disconnecting = false;
      ctl.sync.lastSummary = null;
      app.autoSync?.cancelRetry?.();
      resetHabiticaForm(app);
      ctl.resetAccountMeta();
      app.save();
    },

    // Disconnect and close are state-machine transitions, not action-layer
    // writes: an action asks the controller to start/finish the wait and the
    // controller decides whether the transition is allowed.
    beginDisconnect() {
      if (ctl.sync.disconnecting) return false;
      ctl.sync.disconnecting = true;
      return true;
    },

    endDisconnect() {
      ctl.sync.disconnecting = false;
    },

    async waitForPass() {
      const pending = ctl.sync.promise;
      if (!pending) return;
      try {
        await pending;
      } catch (e) {
        // A failed pass already recorded its error; disconnecting goes on.
      }
    },

    close() {
      ctl.sync.closed = true;
    },

    // One pass, started by Connect, Sync now or the automatic planner (local
    // edits debounced with at least 30 s between automatic starts, and a
    // periodic check). The request budget, rate-limit headers and the 429
    // window bound what one pass can send.
    start(cx, run = syncHabitica, reason = "manual", passOptions = null) {
      if (app.loading || ctl.sync.closed || ctl.sync.running || ctl.sync.disconnecting) return null;
      if (ctl.habitica?.status !== "ready" || !ctl.habitica.client) return null;
      const c = cx ?? app.cx;
      if (!c || typeof c.spawn !== "function") return null;
      const client = ctl.habitica.client;
      // cx.spawn returns a Task handle, not a Promise. The pass publishes its
      // own completion promise so disconnect can wait for it; the promise is
      // cleared and `finished` bumped the moment the pass settles. Closing only
      // signals cancellation and never awaits the pass.
      let settleDone = () => {};
      const done = new Promise((resolve) => {
        settleDone = resolve;
      });
      const finish = (summary) => {
        ctl.sync.running = false;
        ctl.sync.taskCx = null;
        ctl.sync.promise = null;
        ctl.sync.lastSummary = summary;
        ctl.sync.finished += 1;
        if (app.state?.habitica?.rya == null && app.ui?.habitica) app.ui.habitica.ryaChecked = {};
        app.autoSync?.onPassFinished(summary, reason);
        settleDone(summary);
      };
      ctl.sync.running = true;
      ctl.sync.promise = done;
      let task = null;
      try {
        task = c.spawn(async (taskCx) => {
          ctl.sync.taskCx = taskCx;
          let summary;
          try {
            const extra =
              passOptions && typeof passOptions === "object" && passOptions.ryaConfirm
                ? { ryaConfirm: passOptions.ryaConfirm }
                : {};
            summary = await run({
              state: app.state,
              client,
              now: Date.now(),
              budget: MANUAL_BUDGET,
              shouldStop: () => ctl.sync.disconnecting || ctl.sync.closed,
              ...extra,
            });
          } catch (e) {
            const at = Date.now();
            const existing = Number(app.state?.habitica?.blockedUntil) || 0;
            const blockedUntil = existing > at ? existing : 0;
            summary = {
              ok: false,
              done: false,
              requests: 0,
              blockedUntil,
              error: { kind: "api", status: 0, message: "sync failed unexpectedly", at },
              created: 0,
              updated: 0,
              pulled: 0,
              linked: 0,
              imported: 0,
              unlinked: 0,
              mutated: true,
            };
            if (app.state?.habitica) {
              app.state.habitica.lastError = summary.error;
              app.state.habitica.blockedUntil = blockedUntil;
            }
          }
          if (ctl.sync.closed) {
            finish(summary);
            return;
          }
          app.save();
          finish(summary);
          try {
            taskCx?.notify?.();
          } catch (e) {
            // The view was closed or replaced by a reload.
          }
        });
      } catch (e) {
        task = null;
      }
      if (!task) {
        finish(null);
        return null;
      }
      app.autoSync?.onPassStarted(reason);
      return done;
    },
  };
  return ctl;
}
