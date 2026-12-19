// Automatic Habitica sync: local todo/daily changes queue one debounced pass
// (automatic passes start at most once every 30 s), and a periodic check
// catches up an account whose last successful sync is older than the chosen
// period (24 hours by default). The planner owns no I/O: the panel injects the
// clock, timers, readiness and the pass starter, so the rules can be tested
// without a host. Refused starts and spawn failures back off by the same
// cooldown instead of retrying every debounce, and a change made while
// credentials are not ready is queued again when resume() sees them ready.
// A transient read-phase failure (network, timeout, server) is retried with
// bounded backoff; write-phase failures stay manual so a lost create/score
// response is never replayed blindly.

import { PERIOD_HOURS_DEFAULT, periodMsForHours } from "./sync-period.js";

export const AUTO_DEBOUNCE_MS = 2000;
export const AUTO_COOLDOWN_MS = 30000;
export const AUTO_PERIOD_MS = periodMsForHours(PERIOD_HOURS_DEFAULT);
export const AUTO_CHECK_MS = 60 * 60 * 1000;
export const AUTO_RETRY_DELAYS_MS = [60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000];
const RETRYABLE_ERROR_KINDS = new Set(["network", "timeout", "server"]);

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function todoPart(todos) {
  return todos
    .map((t) => ({
      id: String(t?.id ?? ""),
      text: String(t?.text ?? ""),
      note: String(t?.note ?? ""),
      done: t?.done === true,
      sub: (Array.isArray(t?.sub) ? t.sub : [])
        .map((s) => ({ id: String(s?.id ?? ""), text: String(s?.text ?? ""), done: s?.done === true }))
        .sort(byId),
    }))
    .sort(byId);
}

function dailyPart(dailies) {
  return dailies
    .map((d) => {
      const rep = d?.repeat && typeof d.repeat === "object" ? d.repeat : {};
      return {
        id: String(d?.id ?? ""),
        text: String(d?.text ?? ""),
        note: String(d?.note ?? ""),
        startDate: String(d?.startDate ?? ""),
        repeat: {
          freq: String(rep.freq ?? ""),
          every: Number(rep.every) || 0,
          days: Array.isArray(rep.days) ? rep.days.map(Boolean) : [],
          monthDay: Number(rep.monthDay) || 0,
        },
        doneDays: (Array.isArray(d?.doneDays) ? d.doneDays : [])
          .filter((x) => typeof x === "string")
          .slice()
          .sort(),
      };
    })
    .sort(byId);
}

// The part of the local state that syncs with Habitica. Links, snapshots,
// tombstones and local-only fields (order, pause, daily sub-items, sessions)
// are left out so nothing but a real todo/daily edit triggers a pass.
export function syncFingerprint(state) {
  const todos = Array.isArray(state?.todos) ? state.todos : [];
  const dailies = Array.isArray(state?.dailies) ? state.dailies : [];
  return JSON.stringify({ todos: todoPart(todos), dailies: dailyPart(dailies) });
}

export function createAutoSync({
  getState,
  getSync,
  isReady,
  isClosed,
  start,
  after,
  now = () => Date.now(),
  getPeriodMs = () => AUTO_PERIOD_MS,
} = {}) {
  let baseline = null;
  let pending = false;
  let closed = false;
  let timer = null;
  let timerReason = null;
  let checkTimer = null;
  let lastAutoAt = 0;
  let lastPeriodicTryAt = 0;
  let retryCount = 0;

  const cancel = (handle) => {
    if (handle && typeof handle.cancel === "function") {
      try {
        handle.cancel();
      } catch (e) {
        // The timer already went away with its view.
      }
    }
  };
  const clearTimer = () => {
    cancel(timer);
    timer = null;
    timerReason = null;
  };
  const clearCheck = () => {
    cancel(checkTimer);
    checkTimer = null;
  };
  const syncState = () => (typeof getSync === "function" ? getSync() : null) || {};
  const ready = () => !closed && !(isClosed ? isClosed() : false) && !!(isReady && isReady());
  const periodMs = () => {
    let ms = AUTO_PERIOD_MS;
    try {
      ms = Number(getPeriodMs ? getPeriodMs() : AUTO_PERIOD_MS);
    } catch (e) {
      ms = AUTO_PERIOD_MS;
    }
    return Number.isFinite(ms) && ms > 0 ? ms : AUTO_PERIOD_MS;
  };
  const checkDelay = () => Math.min(AUTO_CHECK_MS, Math.max(60000, Math.floor(periodMs() / 4)));
  const schedule = (delay, reason) => {
    if (closed || typeof after !== "function") return false;
    clearTimer();
    timerReason = reason;
    let handle = null;
    try {
      handle = after(Math.max(0, Math.ceil(delay)), (cx) => {
        timer = null;
        timerReason = null;
        run(cx, reason);
      });
    } catch (e) {
      handle = null;
      timerReason = null;
    }
    timer = handle ?? null;
    return !!handle;
  };
  const pendingDelay = (t) => {
    const left = lastAutoAt ? AUTO_COOLDOWN_MS - (t - lastAutoAt) : 0;
    return Math.max(AUTO_DEBOUNCE_MS, left);
  };
  const retryable = (summary) =>
    !!summary &&
    summary.ok === false &&
    summary.cancelled !== true &&
    summary.blocked !== true &&
    summary.mutated !== true &&
    RETRYABLE_ERROR_KINDS.has(summary.error?.kind);
  const cancelRetry = () => {
    if (timer && timerReason === "retry") clearTimer();
    retryCount = 0;
  };
  const scheduleRetry = () => {
    if (retryCount >= AUTO_RETRY_DELAYS_MS.length) return false;
    if (!schedule(AUTO_RETRY_DELAYS_MS[retryCount], "retry")) return false;
    retryCount += 1;
    return true;
  };
  const run = (cx, reason) => {
    if (!ready()) return false;
    const sync = syncState();
    if (sync.disconnecting) return false;
    if (sync.running) return false;
    const t = now();
    const state = getState ? getState() : null;
    if (reason === "periodic") {
      const last = Number(state?.habitica?.lastSyncAt) || 0;
      const period = periodMs();
      if (!(last > 0) || t - last < period) return false;
      if (lastPeriodicTryAt && t - lastPeriodicTryAt < period) return false;
    }
    const blockedUntil = Number(state?.habitica?.blockedUntil) || 0;
    if (blockedUntil > t) {
      schedule(Math.min(blockedUntil - t + 1000, Math.max(periodMs(), AUTO_CHECK_MS)), reason);
      return false;
    }
    if (lastAutoAt && t - lastAutoAt < AUTO_COOLDOWN_MS) {
      schedule(AUTO_COOLDOWN_MS - (t - lastAutoAt), reason);
      return false;
    }
    let started = null;
    try {
      started = start(cx, reason);
    } catch (e) {
      started = null;
    }
    if (!started) {
      // A refused start still counts as an attempt: back off by the cooldown
      // and keep the pending change queued for a later retry, so a failing
      // spawn cannot spin every debounce interval.
      lastAutoAt = t;
      if (reason === "periodic") lastPeriodicTryAt = t;
      if (reason === "retry") scheduleRetry();
      else if (pending && !timer) schedule(AUTO_COOLDOWN_MS, "auto");
      return false;
    }
    pending = false;
    lastAutoAt = t;
    if (reason === "periodic") lastPeriodicTryAt = t;
    return true;
  };
  const periodicCheck = (cx) => {
    if (!ready()) return false;
    const state = getState ? getState() : null;
    const last = Number(state?.habitica?.lastSyncAt) || 0;
    if (!(last > 0)) return false;
    const t = now();
    const period = periodMs();
    if (t - last < period) return false;
    if (lastPeriodicTryAt && t - lastPeriodicTryAt < period) return false;
    const sync = syncState();
    if (sync.running || sync.disconnecting) return false;
    if (pending || timer) return false;
    const blockedUntil = Number(state?.habitica?.blockedUntil) || 0;
    if (blockedUntil > t) return false;
    return schedule(AUTO_DEBOUNCE_MS, "periodic");
  };
  const scheduleCheck = () => {
    if (closed || typeof after !== "function") return;
    clearCheck();
    let handle = null;
    try {
      handle = after(checkDelay(), (cx) => {
        checkTimer = null;
        scheduleCheck();
        periodicCheck(cx);
      });
    } catch (e) {
      handle = null;
    }
    checkTimer = handle ?? null;
  };
  // Called when the user changes the period setting: re-arm the next check
  // at the new cadence and evaluate due again right away. A queued periodic
  // pass that is no longer due (period lengthened) is dropped; a pending local
  // change that shared that timer is rescheduled as an automatic pass.
  const refresh = () => {
    if (closed) return false;
    if (timer && timerReason === "periodic") clearTimer();
    scheduleCheck();
    const due = periodicCheck(null);
    if (!due && pending && !timer && ready()) {
      const sync = syncState();
      if (!sync.disconnecting) schedule(pendingDelay(now()), "auto");
    }
    return due;
  };
  const startAll = (cx) => {
    closed = false;
    retryCount = 0;
    baseline = syncFingerprint(getState ? getState() : null);
    scheduleCheck();
    periodicCheck(cx);
  };
  const noteLocalChange = (state) => {
    if (closed) return false;
    const fp = syncFingerprint(state);
    if (baseline === null) {
      baseline = fp;
      return false;
    }
    if (fp === baseline) return false;
    if (!ready()) return false;
    const sync = syncState();
    if (sync.disconnecting) return false;
    baseline = fp;
    if (timer && timerReason === "retry") {
      clearTimer();
      retryCount = 0;
    }
    pending = true;
    if (!timer) schedule(pendingDelay(now()), "auto");
    return true;
  };
  // Called by the controller once credentials become ready again: a local
  // change made while disconnected did not advance the baseline, so it is
  // queued now (or an already pending change is scheduled again).
  const resume = () => {
    if (closed || !ready()) return false;
    const sync = syncState();
    if (sync.disconnecting) return false;
    cancelRetry();
    const fp = syncFingerprint(getState ? getState() : null);
    if (baseline === null) {
      baseline = fp;
      pending = false;
      return false;
    }
    if (fp !== baseline) {
      baseline = fp;
      pending = true;
    }
    if (!pending) return false;
    if (!timer) schedule(pendingDelay(now()), "auto");
    return true;
  };
  const onPassStarted = (reason) => {
    pending = false;
    clearTimer();
    if (reason !== "retry") retryCount = 0;
  };
  const onPassFinished = (summary) => {
    if (closed) return;
    if (summary === null) {
      // The pass never started (the host refused to spawn it): treat it like
      // a refused start and retry after the cooldown, not after the debounce.
      if (ready() && pending) {
        lastAutoAt = now();
        if (!timer) schedule(AUTO_COOLDOWN_MS, "auto");
      }
      return;
    }
    if (!ready()) return;
    baseline = syncFingerprint(getState ? getState() : null);
    if (summary?.ok === true) retryCount = 0;
    if (pending) {
      if (!timer) schedule(pendingDelay(now()), "auto");
      return;
    }
    if (
      summary &&
      summary.ok === true &&
      summary.done === false &&
      summary.blocked !== true &&
      summary.cancelled !== true
    ) {
      pending = true;
      schedule(AUTO_COOLDOWN_MS, "auto");
      return;
    }
    if (retryable(summary)) {
      if (!scheduleRetry()) retryCount = 0;
      return;
    }
    retryCount = 0;
  };
  const close = () => {
    closed = true;
    pending = false;
    retryCount = 0;
    clearTimer();
    clearCheck();
  };
  return {
    start: startAll,
    noteLocalChange,
    onPassStarted,
    onPassFinished,
    periodicCheck,
    refresh,
    resume,
    cancelRetry,
    close,
  };
}
