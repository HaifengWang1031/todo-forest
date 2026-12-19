// Orchestration for one Habitica sync pass: read the user profile (timezone,
// day start and needsCron), fetch the user's todos, completed todos and
// dailies, settle a pending Record Yesterday's Activity step when needed, then
// merge the linked tasks (see habitica-merge.js), claim or import unlinked
// remote tasks and create missing remote ones (see habitica-import.js). No
// timers and no UI: the panel decides when a pass runs and saves the state
// afterwards.

import { cleanText } from "../focus/text.js";
import { localDayAt, remoteTaskId } from "./habitica-mapping.js";
import { defaultSyncState } from "./sync-state.js";
import { normalizeDayStart, normalizeTimezoneOffset } from "./sync-normalize.js";
import { applyRyaHistory, applyRyaPendingState, ryaPlan } from "./habitica-rya.js";
import { createMerger } from "./habitica-merge.js";
import { createImporter } from "./habitica-import.js";

// One pass makes at most this many requests; it can be started by Connect,
// Sync now, a coalesced local edit or the 24-hour check (see auto-sync.js).
export const MANUAL_BUDGET = 24;

const WRITE_METHODS = new Set([
  "createTasks",
  "updateTask",
  "scoreTask",
  "addChecklistItem",
  "updateChecklistItem",
  "deleteChecklistItem",
  "bulkScore",
  "cron",
]);

// Mark the first attempted write so a failed pass can tell whether an
// automatic retry is safe: re-sending a lost create/score response could
// duplicate a task or score. A pass that failed in its read phase stays clean.
function trackWrites(client, mark) {
  const out = {};
  for (const key of Object.keys(client)) {
    const fn = client[key];
    if (typeof fn !== "function") continue;
    out[key] = WRITE_METHODS.has(key)
      ? (...args) => {
          mark();
          return fn.apply(client, args);
        }
      : (...args) => fn.apply(client, args);
  }
  return out;
}

function lastErrorFrom(error, at) {
  const e = error && typeof error === "object" ? error : {};
  return {
    kind: typeof e.kind === "string" && e.kind ? e.kind : "http",
    status: Number.isFinite(Number(e.status)) ? Math.round(Number(e.status)) : 0,
    message: typeof e.message === "string" ? e.message.slice(0, 200) : "",
    at,
  };
}

export async function syncHabitica({
  state,
  client,
  now = Date.now(),
  budget = MANUAL_BUDGET,
  timezoneOffset,
  shouldStop,
  ryaConfirm,
} = {}) {
  if (!state || !client) throw new Error("syncHabitica needs a state and a client");
  if (!state.habitica || typeof state.habitica !== "object") {
    state.habitica = defaultSyncState();
  }
  const h = state.habitica;
  const counts = { created: 0, updated: 0, pulled: 0, linked: 0, imported: 0, unlinked: 0 };
  const api = {
    requests: 0,
    budget: Number.isFinite(Number(budget)) ? Math.max(0, Math.floor(Number(budget))) : MANUAL_BUDGET,
    remaining: null,
    resetInMs: null,
    blockedUntil: Number.isFinite(Number(h.blockedUntil)) ? Number(h.blockedUntil) : 0,
    error: null,
    cancelled: false,
    mutated: false,
  };
  const tracked = trackWrites(client, () => {
    api.mutated = true;
  });

  if (now < api.blockedUntil) {
    return {
      ok: true,
      done: false,
      blocked: true,
      requests: 0,
      blockedUntil: api.blockedUntil,
      error: null,
      mutated: false,
      ...counts,
    };
  }

  const summary = (extra = {}) => {
    const blockedUntil = api.blockedUntil > now ? api.blockedUntil : 0;
    h.blockedUntil = blockedUntil;
    if (api.error) {
      h.lastError = api.error;
    } else {
      h.lastError = null;
      if (!api.cancelled) h.lastSyncAt = now;
    }
    return {
      ok: api.error === null,
      done: api.error === null && extra.stopped !== true,
      cancelled: api.cancelled,
      requests: api.requests,
      blockedUntil,
      error: api.error,
      ...counts,
      mutated: api.mutated,
      ...extra,
    };
  };

  const applyRate = (rate) => {
    if (!rate || typeof rate !== "object") return;
    if (Number.isFinite(Number(rate.resetInMs))) api.resetInMs = Number(rate.resetInMs);
    if (rate.remaining !== null && rate.remaining !== undefined && Number.isFinite(Number(rate.remaining))) {
      api.remaining = Number(rate.remaining);
      if (api.remaining <= 0) {
        api.blockedUntil = Math.max(api.blockedUntil, now + (api.resetInMs ?? 60000));
      }
    }
  };

  const request = async (fn) => {
    if (typeof shouldStop === "function" && shouldStop()) {
      api.cancelled = true;
      return { stop: "cancelled" };
    }
    if (api.requests >= api.budget) return { stop: "budget" };
    if (api.blockedUntil > now) return { stop: "rate" };
    if (api.remaining !== null && api.remaining <= 1) {
      api.blockedUntil = Math.max(api.blockedUntil, now + (api.resetInMs ?? 60000));
      return { stop: "rate" };
    }
    api.requests += 1;
    const res = await fn();
    if (res && res.ok) {
      applyRate(res.rate);
      return res;
    }
    const error = res?.error ?? { kind: "http", status: 0, message: "request failed", retryAfterMs: null };
    if (error.kind === "rate-limit") {
      api.blockedUntil = Math.max(api.blockedUntil, now + (Number(error.retryAfterMs) || 60000));
      if (error.rate) applyRate(error.rate);
      return { stop: "rate", error };
    }
    return { ok: false, error };
  };

  const stopFor = (res) => {
    if (!res) return null;
    if (res.stop) {
      if (res.stop === "rate" && api.error === null) {
        api.error = res.error
          ? lastErrorFrom(res.error, now)
          : { kind: "rate-limit", status: 429, message: "rate limit window reached", at: now };
      }
      return res.stop;
    }
    if (!res.ok) {
      api.error = lastErrorFrom(res.error, now);
      return "error";
    }
    return null;
  };

  const fail = (kind, status, message) => {
    api.error = { kind, status, message, at: now };
    return "error";
  };

  // ---- profile: timezone, day start and RYA flag ----------------------------

  const me = await request(() => tracked.getUser());
  const profileStop = stopFor(me);
  if (profileStop) return summary({ stopped: true });
  const providedTz = normalizeTimezoneOffset(timezoneOffset);
  const profileTz = normalizeTimezoneOffset(me.data?.preferences?.timezoneOffset);
  let tz;
  if (providedTz !== null) {
    tz = providedTz;
    if (h.timezoneOffset !== tz) h.timezoneOffset = tz;
  } else if (profileTz !== null) {
    tz = profileTz;
    if (h.timezoneOffset !== tz) h.timezoneOffset = tz;
  } else {
    const cached = normalizeTimezoneOffset(h.timezoneOffset);
    if (cached !== null) {
      tz = cached;
    } else {
      // A missing or invalid profile offset is not stored, so the next pass
      // asks again; this pass aligns with the machine while it waits.
      tz = normalizeTimezoneOffset(new Date(now).getTimezoneOffset()) ?? 0;
      h.timezoneOffset = null;
    }
  }
  const dayStart = normalizeDayStart(me.data?.preferences?.dayStart);
  const needsCron = me.data?.needsCron === true;
  // "Today" for dailies follows the Habitica profile's timezone and custom
  // day start, not the machine's.
  const today = localDayAt(now, tz, dayStart);

  // ---- fetch remote tasks ----------------------------------------------------

  const fetchList = async (type) => {
    const res = await request(() => tracked.getTasks(type));
    const stop = stopFor(res);
    if (stop) return { stop };
    if (!Array.isArray(res.data)) return { stop: fail("protocol", 200, "unexpected task list") };
    return { list: res.data };
  };

  const fetchTasks = async () => {
    const todosFetch = await fetchList("todos");
    if (todosFetch.stop) return { stop: todosFetch.stop };
    const completedFetch = await fetchList("completedTodos");
    if (completedFetch.stop) return { stop: completedFetch.stop };
    const dailysFetch = await fetchList("dailys");
    if (dailysFetch.stop) return { stop: dailysFetch.stop };
    return { todos: todosFetch.list, completed: completedFetch.list, dailys: dailysFetch.list };
  };

  const addRemote = (map, list, expectedType) => {
    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;
      if (raw.type && raw.type !== expectedType) continue;
      const id = remoteTaskId(raw);
      if (id) map.set(id, raw);
    }
  };
  const buildMaps = (data) => {
    const todosMap = new Map();
    addRemote(todosMap, data.todos, "todo");
    addRemote(todosMap, data.completed, "todo");
    const dailysMap = new Map();
    addRemote(dailysMap, data.dailys, "daily");
    return { todosMap, dailysMap };
  };

  let tasksData = await fetchTasks();
  if (tasksData.stop) return summary({ stopped: true });
  let maps = buildMaps(tasksData);
  let remoteTodos = maps.todosMap;
  let remoteDailys = maps.dailysMap;
  let skipDailies = false;
  let ryaHistory = null;

  // ---- RYA: confirm yesterday before any daily sync --------------------------

  if (needsCron) {
    let plan = ryaPlan(tasksData.dailys, { now, timezoneOffset: tz, dayStart });
    applyRyaPendingState(state, { day: plan.day, today, remoteById: remoteDailys, timezoneOffset: tz });
    const savePending = () => {
      h.rya = {
        needed: true,
        day: plan.day,
        candidates: plan.candidates.map((c) => ({ id: c.id, text: c.text })),
      };
    };
    const settleCron = async () => {
      const res = await request(() => tracked.cron());
      const stop = stopFor(res);
      if (stop) {
        savePending();
        return { stop };
      }
      h.rya = null;
      const doneIds = new Set(plan.completedIds);
      const refreshed = await fetchTasks();
      if (refreshed.stop) return { stop: refreshed.stop };
      tasksData = refreshed;
      maps = buildMaps(tasksData);
      remoteTodos = maps.todosMap;
      remoteDailys = maps.dailysMap;
      ryaHistory = { day: plan.day, ids: doneIds };
      return { ok: true };
    };
    if (ryaConfirm) {
      const checked = new Set(
        Array.isArray(ryaConfirm.checked) ? ryaConfirm.checked.filter((id) => typeof id === "string") : [],
      );
      const selected = plan.candidates.filter((c) => checked.has(c.id)).map((c) => c.id);
      if (selected.length > 0) {
        const res = await request(() => tracked.bulkScore(selected.map((id) => ({ id, direction: "up" }))));
        const stop = stopFor(res);
        if (stop) {
          savePending();
          return summary({ stopped: true });
        }
        for (const id of selected) {
          const raw = remoteDailys.get(id);
          if (raw) raw.completed = true;
        }
        plan = ryaPlan(tasksData.dailys, { now, timezoneOffset: tz, dayStart });
        applyRyaPendingState(state, { day: plan.day, today, remoteById: remoteDailys, timezoneOffset: tz });
      }
      const settled = await settleCron();
      if (settled.stop) return summary({ stopped: true });
    } else if (plan.candidates.length === 0) {
      // The official client runs cron straight away when nothing is left to
      // confirm; save the pending marker first so a failed cron can be retried.
      savePending();
      const settled = await settleCron();
      if (settled.stop) return summary({ stopped: true });
    } else {
      savePending();
      skipDailies = true;
    }
  } else {
    h.rya = null;
  }

  // ---- linked tasks ----------------------------------------------------------

  const labelError = (task) => {
    if (!api.error) return;
    const label = cleanText(task?.text);
    if (!label || api.error.message.startsWith(label)) return;
    api.error.message = cleanText(label + ": " + (api.error.message || "sync failed"), 200);
  };
  const context = { client: tracked, now, today, tz, request, stopFor, fail, labelError, counts, remoteTodos, remoteDailys };
  const { mergeLinkedTodo, mergeLinkedDaily } = createMerger(context);
  const importer = createImporter({
    ...context,
    state,
    mergeTodo: mergeLinkedTodo,
    mergeDaily: mergeLinkedDaily,
  });
  let stopped = false;
  for (const todo of state.todos ?? []) {
    if (!todo.habitica) continue;
    const stop = await mergeLinkedTodo(todo);
    if (stop) {
      if (stop === "error") labelError(todo);
      stopped = true;
      break;
    }
  }
  if (!stopped && !skipDailies) {
    for (const daily of state.dailies ?? []) {
      if (!daily.habitica) continue;
      const stop = await mergeLinkedDaily(daily);
      if (stop) {
        if (stop === "error") labelError(daily);
        stopped = true;
        break;
      }
    }
  }

  // ---- claim, import, create ------------------------------------------------

  const ignored = new Set(Array.isArray(h.ignored) ? h.ignored : []);
  const claimed = new Set();
  for (const t of state.todos ?? []) if (t.habitica?.id) claimed.add(t.habitica.id);
  for (const d of state.dailies ?? []) if (d.habitica?.id) claimed.add(d.habitica.id);

  if (!stopped) {
    const stop = await importer.linkByText(claimed, ignored, { dailies: !skipDailies });
    if (stop) stopped = true;
  }
  if (!stopped) importer.importRemote(claimed, ignored, { dailies: !skipDailies });
  if (ryaHistory) applyRyaHistory(state, ryaHistory.day, ryaHistory.ids);
  if (!stopped) {
    const stop = await importer.createLocal({ dailies: !skipDailies });
    if (stop) stopped = true;
  }
  if (stopped) return summary({ stopped: true });
  return summary();
}
