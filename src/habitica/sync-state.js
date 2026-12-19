// Schema and sanitising for the Habitica sync metadata kept in state.json:
// remote ids, task links and their snapshots, the account-level sync record,
// the tombstone list of locally deleted remote ids and the undo hook that
// preserves live sync bookkeeping. Pure data rules only (no API shapes, no
// herdr/gpui/network), so the store, undo composition and mapping/merge
// modules can all rely on it.

import { MAX_SUB_ITEMS, NOTE_LIMIT, cleanRemoteId, cleanText } from "../focus/text.js";
import { normalizeRepeat } from "../focus/recurrence.js";
import { isDayKey } from "../focus/stats.js";
import { normalizeTimezoneOffset } from "./sync-normalize.js";

export const IGNORED_LIMIT = 200;
export const RYA_CANDIDATE_LIMIT = 200;

export function cleanTodoSnapshot(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const text = cleanText(raw.text);
  if (!text) return null;
  const subs = [];
  if (Array.isArray(raw.subs)) {
    for (const item of raw.subs) {
      if (subs.length >= MAX_SUB_ITEMS) break;
      if (!item || typeof item !== "object") continue;
      const hid = cleanRemoteId(item.hid);
      const subText = cleanText(item.text);
      if (!hid || !subText) continue;
      subs.push({
        id: typeof item.id === "string" ? item.id : "",
        hid,
        text: subText,
        done: item.done === true,
      });
    }
  }
  return { text, note: cleanText(raw.note, NOTE_LIMIT), done: raw.done === true, subs };
}

export function cleanDailySnapshot(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const text = cleanText(raw.text);
  if (!text) return null;
  const startDate = isDayKey(raw.startDate) ? raw.startDate : null;
  if (!startDate) return null;
  const doneDay = isDayKey(raw.doneDay) ? raw.doneDay : null;
  return {
    text,
    note: cleanText(raw.note, NOTE_LIMIT),
    startDate,
    repeat: normalizeRepeat(raw.repeat),
    doneDay,
    done: doneDay !== null && raw.done === true,
  };
}

// A task's link is kept only when its id and snapshot are both usable;
// otherwise the task is treated as unlinked and matched again on next sync.
export function cleanHabiticaLink(raw, kind) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const id = cleanRemoteId(raw.id);
  if (!id) return null;
  const snapshot = kind === "daily" ? cleanDailySnapshot(raw.snapshot) : cleanTodoSnapshot(raw.snapshot);
  if (!snapshot) return null;
  const synced = Number(raw.syncedAt);
  return { id, syncedAt: Number.isFinite(synced) && synced > 0 ? synced : 0, snapshot };
}

export function cleanLastError(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const kind = typeof raw.kind === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(raw.kind) ? raw.kind : "";
  if (!kind) return null;
  const statusRaw = Number(raw.status);
  const atRaw = Number(raw.at);
  return {
    kind,
    status: Number.isFinite(statusRaw) && statusRaw >= 0 && statusRaw <= 999 ? Math.round(statusRaw) : 0,
    message: cleanText(raw.message, 200),
    at: Number.isFinite(atRaw) && atRaw > 0 ? atRaw : 0,
  };
}

export function cleanIgnored(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const value of raw) {
    const id = cleanRemoteId(value);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.slice(-IGNORED_LIMIT);
}

// The pending Record Yesterday's Activity check: null when there is nothing
// to confirm, otherwise the logical day and the remote dailies still awaiting
// an answer. Older saved states without this field load as null.
export function cleanRyaState(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (raw.needed !== true || !isDayKey(raw.day)) return null;
  const candidates = [];
  const seen = new Set();
  if (Array.isArray(raw.candidates)) {
    for (const item of raw.candidates) {
      if (candidates.length >= RYA_CANDIDATE_LIMIT) break;
      if (!item || typeof item !== "object") continue;
      const id = cleanRemoteId(item.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      candidates.push({ id, text: cleanText(item.text) });
    }
  }
  return { needed: true, day: raw.day, candidates };
}

export function defaultSyncState() {
  return { lastSyncAt: 0, lastError: null, blockedUntil: 0, timezoneOffset: null, ignored: [], rya: null };
}

export function cleanSyncState(raw) {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const lastSyncAt = Number(r.lastSyncAt);
  const blockedUntil = Number(r.blockedUntil);
  return {
    lastSyncAt: Number.isFinite(lastSyncAt) && lastSyncAt > 0 ? lastSyncAt : 0,
    lastError: cleanLastError(r.lastError),
    blockedUntil: Number.isFinite(blockedUntil) && blockedUntil > 0 ? blockedUntil : 0,
    timezoneOffset: normalizeTimezoneOffset(r.timezoneOffset),
    ignored: cleanIgnored(r.ignored),
    rya: cleanRyaState(r.rya),
  };
}

// A remote task deleted locally stays on Habitica; its id is remembered so
// the next sync does not import it back as a new task.
export function addIgnored(state, remoteId) {
  const id = cleanRemoteId(remoteId);
  if (!state || !id) return;
  if (!state.habitica || typeof state.habitica !== "object") state.habitica = defaultSyncState();
  const list = Array.isArray(state.habitica.ignored) ? state.habitica.ignored.filter((x) => typeof x === "string") : [];
  state.habitica.ignored = cleanIgnored(list.includes(id) ? list : [...list, id]);
}

export function rememberDeleted(state, task) {
  const id = cleanRemoteId(task?.habitica?.id);
  if (id) addIgnored(state, id);
}

export function clearTaskLink(task) {
  if (!task || typeof task !== "object") return;
  delete task.habitica;
  if (Array.isArray(task.sub)) {
    task.sub = task.sub.map((s) => {
      if (!s || typeof s !== "object" || !("hid" in s)) return s;
      const { hid, ...rest } = s;
      return rest;
    });
  }
}

// The remote task is gone: keep the local one, unlink it, and remember that
// it stays local so later passes do not upload it again.
export function detachTask(task) {
  if (!task || typeof task !== "object") return;
  clearTaskLink(task);
  task.habiticaDetached = true;
}

// Tombstones survive an undo of a restore: the list from before the restore
// and the live list both contribute, restored ids leave it, and the merged
// list keeps order without duplicates within the limit.
export function mergeIgnored(currentRaw, snapRaw, restoredIds) {
  const current = Array.isArray(currentRaw) ? currentRaw : [];
  const snap = Array.isArray(snapRaw) ? snapRaw : [];
  const restored = restoredIds instanceof Set ? restoredIds : new Set();
  const merged = [];
  const seen = new Set();
  const add = (id) => {
    if (typeof id !== "string" || !id || restored.has(id) || seen.has(id)) return;
    seen.add(id);
    merged.push(id);
  };
  for (const id of snap) add(id);
  for (const id of current) add(id);
  return merged.slice(-IGNORED_LIMIT);
}

const clone = (value) => JSON.parse(JSON.stringify(value));

// The task-level sync metadata belongs to the live state, not to the content
// an undo brings back: a rename that was already pushed to Habitica and then
// undone must look like a new local change against the current snapshot, not
// like an old snapshot the next sync would pull back. A task restored from a
// deletion keeps its link (its remote id leaves the ignored list), while a
// task still present keeps the metadata it has now, including sub-item ids.
function keepTaskSync(snapTask, currentTask, restoredIds) {
  if (!snapTask || typeof snapTask !== "object") return snapTask;
  const out = { ...snapTask };
  if (currentTask) {
    if (currentTask.habitica) out.habitica = clone(currentTask.habitica);
    else delete out.habitica;
    if (currentTask.habiticaDetached === true) out.habiticaDetached = true;
    else delete out.habiticaDetached;
    if (Array.isArray(out.sub)) {
      const hids = new Map();
      for (const s of Array.isArray(currentTask.sub) ? currentTask.sub : []) {
        if (s && typeof s.id === "string") hids.set(s.id, typeof s.hid === "string" ? s.hid : "");
      }
      out.sub = out.sub.map((s) => {
        if (!s || typeof s !== "object" || !hids.has(s.id)) return s;
        const next = { ...s };
        const hid = hids.get(s.id);
        if (hid) next.hid = hid;
        else delete next.hid;
        return next;
      });
    }
  } else if (out.habitica && typeof out.habitica.id === "string" && out.habitica.id) {
    restoredIds.add(out.habitica.id);
  }
  return out;
}

// The hook applyUndo runs for the sync fields: keep the live account metadata
// and task-level links while content (and sessions, handled by undo.js) is
// restored. The generic undo module stays free of Habitica rules.
export function preserveUndoSync(restored, snap, current) {
  const currentTodos = new Map((Array.isArray(current?.todos) ? current.todos : []).map((t) => [t && t.id, t]));
  const currentDailies = new Map((Array.isArray(current?.dailies) ? current.dailies : []).map((d) => [d && d.id, d]));
  const restoredIds = new Set();
  const todos = (Array.isArray(restored?.todos) ? restored.todos : []).map((t) =>
    keepTaskSync(t, currentTodos.get(t && t.id), restoredIds),
  );
  const dailies = (Array.isArray(restored?.dailies) ? restored.dailies : []).map((d) =>
    keepTaskSync(d, currentDailies.get(d && d.id), restoredIds),
  );
  let habitica = current?.habitica ?? restored?.habitica;
  if (habitica) {
    const currentIgnored = Array.isArray(habitica.ignored) ? habitica.ignored : [];
    const snapIgnored = Array.isArray(snap?.habitica?.ignored) ? snap.habitica.ignored : [];
    const ignored = mergeIgnored(currentIgnored, snapIgnored, restoredIds);
    const same = ignored.length === currentIgnored.length && ignored.every((id, i) => id === currentIgnored[i]);
    if (!same) habitica = { ...habitica, ignored };
  }
  return { ...restored, todos, dailies, habitica };
}
