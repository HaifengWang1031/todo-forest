import { checking, readTextFile, writeTextFile } from "herdr";
import * as fs from "fs/promises";
import { clampMinutes, cleanSpecies, TIER_KEYS, tierForMinutes } from "../focus/plant.js";
import { NOTE_LIMIT, cleanText, dayOf, newId } from "../focus/text.js";
import { DAILY_HISTORY_LIMIT, normalizeRepeat, normalizeSub } from "../focus/recurrence.js";
import { BREAK_MINUTES } from "../focus/focus.js";
import { foldSessions, isDayKey, shiftDay } from "../focus/stats.js";
import { cleanHabiticaLink, cleanSyncState, defaultSyncState } from "../habitica/sync-state.js";
import { PERIOD_HOURS_DEFAULT, cleanPeriodHours } from "../habitica/sync-period.js";
import { backupDir, dataDir, statePath } from "./paths.js";

export const STATE_VERSION = 3;
// Focus sessions keep day-level detail for this many days; older ones are
// folded into monthly totals so the state file cannot grow without bound.
export const SESSION_DETAIL_DAYS = 90;
export const BACKUP_KEEP = 5;

const MODES = new Set(["leave", "manual", "none"]);
const LANGS = new Set(["zh", "en"]);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

export function defaultState() {
  return {
    version: STATE_VERSION,
    settings: {
      mode: "manual",
      sound: true,
      lastMinutes: 25,
      lang: "zh",
      hideNotDue: false,
      syncPeriodHours: PERIOD_HOURS_DEFAULT,
      species: "oak",
    },
    active: null,
    pendingTodoId: null,
    todos: [],
    dailies: [],
    sessions: [],
    archive: [],
    streak: { current: 0, longest: 0, lastDay: null },
    totals: { trees: 0, withered: 0, minutes: 0 },
    habitica: defaultSyncState(),
  };
}

// v1 stored weekly "routines"; in v2 they are dailies (a weekly check mark
// does not carry over to a per-day history). Unknown versions are read as-is
// and sanitised field by field below.
export function migrateState(input) {
  if (!input || typeof input !== "object") return {};
  const out = { ...input };
  if (!Array.isArray(out.dailies) && Array.isArray(out.routines)) out.dailies = out.routines;
  delete out.routines;
  return out;
}

// A file written by a newer version of the mod cannot be read safely; the
// text is preserved in backups instead of being silently rewritten as v2.
export function isFutureState(input) {
  const v = input?.version;
  return typeof v === "number" && Number.isFinite(v) && v > STATE_VERSION;
}

const STATE_KEYS = ["todos", "dailies", "routines", "sessions", "settings", "archive", "streak", "totals"];

// What a parsed backup is: "ok" only when it carries a readable version and at
// least one state section, so "{}" or "[]" cannot silently restore defaults.
function backupKind(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "unreadable";
  if (isFutureState(parsed)) return "future";
  const v = parsed.version;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 1) return "unreadable";
  return STATE_KEYS.some((k) => k in parsed) ? "ok" : "unreadable";
}

const idOf = (raw, prefix, i) =>
  typeof raw === "string" && raw ? raw : prefix + "_" + i + "_" + Math.random().toString(36).slice(2, 8);

const cleanDays = (v) =>
  Array.isArray(v)
    ? Array.from(new Set(v.filter((x) => typeof x === "string" && DAY_RE.test(x))))
        .sort()
        .slice(-DAILY_HISTORY_LIMIT)
    : [];

const count = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0);
const textOrNull = (v) => (typeof v === "string" && v ? cleanText(v) : null);
const numberOr = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

// A running timer survives a restart, but only when its numbers make sense.
function cleanActive(raw) {
  if (!raw || typeof raw !== "object" || (raw.kind !== "focus" && raw.kind !== "break")) return null;
  const startedAt = Number(raw.startedAt);
  const endsAt = Number(raw.endsAt);
  if (!Number.isFinite(startedAt) || !Number.isFinite(endsAt) || endsAt <= startedAt) return null;
  const active = {
    ...raw,
    id: typeof raw.id === "string" && raw.id ? raw.id : newId(raw.kind === "focus" ? "s" : "b", startedAt),
    kind: raw.kind,
    startedAt,
    endsAt,
  };
  if (raw.kind === "focus") {
    active.plannedMinutes = clampMinutes(raw.plannedMinutes);
    active.todoId = typeof raw.todoId === "string" ? raw.todoId : null;
    active.todoText = textOrNull(raw.todoText);
    active.tier = tierForMinutes(active.plannedMinutes);
    active.species = cleanSpecies(raw.species);
    active.lastSeenAt = numberOr(raw.lastSeenAt, startedAt);
  } else {
    active.minutes = numberOr(raw.minutes, BREAK_MINUTES);
  }
  return active;
}

// One finished session. Bad numbers are replaced rather than dropped, so a
// damaged record still shows up in the forest instead of vanishing.
function cleanSession(raw, i) {
  if (!raw || raw.kind !== "focus" || !DAY_RE.test(String(raw.date))) return null;
  const planned = clampMinutes(raw.plannedMinutes);
  const grown = raw.result === "grown";
  const minutes = Number(raw.minutes);
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : "s_" + i,
    kind: "focus",
    date: raw.date,
    startedAt: numberOr(raw.startedAt, 0),
    endedAt: numberOr(raw.endedAt, 0),
    plannedMinutes: planned,
    minutes: grown ? (Number.isFinite(minutes) && minutes >= 0 ? Math.round(minutes) : planned) : 0,
    result: grown ? "grown" : "withered",
    cause: typeof raw.cause === "string" ? raw.cause : null,
    todoId: typeof raw.todoId === "string" ? raw.todoId : null,
    todoText: textOrNull(raw.todoText),
    species: cleanSpecies(raw.species),
    tier: TIER_KEYS.includes(raw.tier) ? raw.tier : tierForMinutes(planned),
  };
}

function cleanArchive(raw) {
  if (!Array.isArray(raw)) return [];
  const byMonth = new Map();
  for (const row of raw) {
    if (!row || typeof row !== "object" || !MONTH_RE.test(String(row.month))) continue;
    byMonth.set(row.month, {
      month: row.month,
      grown: count(row.grown),
      withered: count(row.withered),
      minutes: count(row.minutes),
    });
  }
  return Array.from(byMonth.values()).sort((a, b) => (a.month < b.month ? -1 : 1));
}

function mergeArchive(base, extra) {
  const byMonth = new Map(cleanArchive(base).map((row) => [row.month, { ...row }]));
  for (const row of extra) {
    const cur = byMonth.get(row.month) ?? { month: row.month, grown: 0, withered: 0, minutes: 0 };
    cur.grown += count(row.grown);
    cur.withered += count(row.withered);
    cur.minutes += count(row.minutes);
    byMonth.set(row.month, cur);
  }
  return Array.from(byMonth.values()).sort((a, b) => (a.month < b.month ? -1 : 1));
}

// Move sessions older than the detail window into the monthly archive.
export function pruneSessions(state, today) {
  const { kept, folded } = foldSessions(state.sessions ?? [], shiftDay(today, -SESSION_DETAIL_DAYS));
  if (!folded.length) return state;
  state.sessions = kept;
  state.archive = mergeArchive(state.archive, folded);
  return state;
}

export function normalizeState(input, now = Date.now()) {
  const st = defaultState();
  const raw = migrateState(input);
  const s = raw.settings && typeof raw.settings === "object" ? raw.settings : {};
  st.settings.mode = MODES.has(s.mode) ? s.mode : "manual";
  st.settings.sound = s.sound !== false;
  const last = Number(s.lastMinutes ?? s.lastPreset);
  st.settings.lastMinutes = Number.isFinite(last) && last > 0 ? clampMinutes(last) : 25;
  st.settings.lang = LANGS.has(s.lang) ? s.lang : "zh";
  st.settings.hideNotDue = s.hideNotDue === true;
  st.settings.syncPeriodHours = cleanPeriodHours(s.syncPeriodHours);
  st.settings.species = cleanSpecies(s.species);
  st.active = cleanActive(raw.active);
  st.pendingTodoId = typeof raw.pendingTodoId === "string" ? raw.pendingTodoId : null;
  st.todos = (Array.isArray(raw.todos) ? raw.todos : [])
    .filter((t) => t && typeof t.text === "string")
    .map((t, i) => {
      const link = cleanHabiticaLink(t.habitica, "todo");
      return {
        id: idOf(t.id, "t", i),
        text: cleanText(t.text),
        note: cleanText(t.note, NOTE_LIMIT),
        sub: normalizeSub(t.sub),
        done: !!t.done,
        createdAt: Number(t.createdAt) || 0,
        doneAt: t.doneAt ?? null,
        ...(link ? { habitica: link } : {}),
        ...(t.habiticaDetached === true ? { habiticaDetached: true } : {}),
      };
    })
    .filter((t) => t.text);
  st.dailies = (Array.isArray(raw.dailies) ? raw.dailies : [])
    .filter((r) => r && typeof r.text === "string")
    .map((r, i) => {
      const createdAt = Number(r.createdAt) || 0;
      const startDate = isDayKey(r.startDate) ? r.startDate : dayOf(createdAt || now);
      const sub = normalizeSub(r.sub);
      const subIds = new Set(sub.map((x) => x.id));
      const link = cleanHabiticaLink(r.habitica, "daily");
      return {
        id: idOf(r.id, "d", i),
        text: cleanText(r.text),
        note: cleanText(r.note, NOTE_LIMIT),
        createdAt,
        startDate,
        paused: r.paused === true,
        repeat: normalizeRepeat({
          monthDay: Number(startDate.slice(8, 10)),
          ...(r.repeat && typeof r.repeat === "object" ? r.repeat : {}),
        }),
        doneDays: cleanDays(r.doneDays),
        sub,
        subDoneDay: isDayKey(r.subDoneDay) ? r.subDoneDay : null,
        subDoneIds: Array.isArray(r.subDoneIds) ? r.subDoneIds.filter((id) => typeof id === "string" && subIds.has(id)) : [],
        ...(link ? { habitica: link } : {}),
        ...(r.habiticaDetached === true ? { habiticaDetached: true } : {}),
      };
    })
    .filter((d) => d.text);
  st.sessions = (Array.isArray(raw.sessions) ? raw.sessions : []).map(cleanSession).filter(Boolean);
  st.archive = cleanArchive(raw.archive);
  pruneSessions(st, dayOf(now));
  if (raw.streak && typeof raw.streak === "object") {
    st.streak.current = count(raw.streak.current);
    st.streak.longest = count(raw.streak.longest);
    st.streak.lastDay = typeof raw.streak.lastDay === "string" ? raw.streak.lastDay : null;
  }
  if (raw.totals && typeof raw.totals === "object") {
    st.totals.trees = count(raw.totals.trees);
    st.totals.withered = count(raw.totals.withered);
    st.totals.minutes = count(raw.totals.minutes);
  }
  st.habitica = cleanSyncState(raw.habitica);
  return st;
}

function stamp(now) {
  const d = new Date(now);
  const p = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds())
  );
}

async function backupNames(prefix) {
  try {
    const names = await fs.readdir(backupDir());
    return names.filter((n) => n.startsWith(prefix + "-") && n.endsWith(".json")).sort();
  } catch (e) {
    return [];
  }
}

// Write a copy under backups/, keeping the newest BACKUP_KEEP of that kind.
async function writeBackup(text, prefix, now = Date.now()) {
  const dir = backupDir();
  await fs.mkdir(dir, { recursive: true });
  const name = prefix + "-" + stamp(now) + ".json";
  await fs.writeFile(dir + "/" + name, text);
  const names = await backupNames(prefix);
  for (const old of names.slice(0, Math.max(0, names.length - BACKUP_KEEP))) {
    try {
      await fs.unlink(dir + "/" + old);
    } catch (e) {
      // A backup removed by someone else must not block this save.
    }
  }
  return dir + "/" + name;
}

// One writer. Saves are serialised and collapse to the newest text; the last
// text we read or wrote is the expected snapshot for writeTextFile. On a
// stale snapshot the file changed underneath us: the on-disk copy is kept
// under backups/ before the in-memory state (the latest change) is written
// over it.
export function createStore() {
  const file = statePath();
  let state = defaultState();
  let lastText = null;
  let tail = Promise.resolve();
  let queued = null;
  let failed = null;
  let notice = null;
  let restoreInfo = { skipped: 0, skippedUnreadable: 0, skippedFuture: 0, backup: null };

  const snapshot = () => JSON.stringify(state, null, 2) + "\n";

  async function flush() {
    const text = queued;
    queued = null;
    if (text === null) return;
    if (text === lastText) {
      failed = null;
      return;
    }
    try {
      await writeTextFile(file, text, lastText);
      lastText = text;
      failed = null;
    } catch (e) {
      try {
        const cur = await readTextFile(file).catch(() => null);
        if (typeof cur === "string" && cur !== lastText) await writeBackup(cur, "conflict").catch(() => {});
        await writeTextFile(file, text, cur);
        lastText = text;
        failed = null;
      } catch (e2) {
        failed = e2;
      }
    }
  }

  async function ensureDir() {
    if (checking()) return;
    try {
      await fs.mkdir(dataDir(), { recursive: true });
    } catch (e) {
      // A write below reports a real failure.
    }
  }

  const store = {
    get state() {
      return state;
    },
    get lastText() {
      return lastText;
    },
    get lastError() {
      return failed;
    },
    // "corrupt" once a load found unreadable JSON, "future" when the file
    // comes from a newer version (the original is in backups/ in both cases).
    get notice() {
      return notice;
    },
    // What the last restoreLatest() skipped and which backup it used.
    get lastRestoreInfo() {
      return restoreInfo;
    },
    async load() {
      await ensureDir();
      let text = null;
      try {
        text = await readTextFile(file);
      } catch (e) {
        text = null;
      }
      lastText = text;
      let parsed = null;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch (e) {
          parsed = null;
          notice = "corrupt";
          await writeBackup(text, "corrupt").catch(() => {});
        }
        if (parsed && isFutureState(parsed)) {
          parsed = null;
          notice = "future";
          await writeBackup(text, "future").catch(() => {});
        }
      }
      state = normalizeState(parsed);
      return state;
    },
    set(next) {
      state = next;
    },
    // Only the newest text is written: rapid changes collapse into one write
    // instead of a queue of stale snapshots.
    save() {
      pruneSessions(state, dayOf(Date.now()));
      queued = snapshot();
      tail = tail.then(flush);
      return tail;
    },
    whenSaved() {
      return tail;
    },
    async backup() {
      return writeBackup(snapshot(), "state");
    },
    async listBackups() {
      return backupNames("state");
    },
    // Replace the in-memory state with the newest readable manual backup (the
    // caller saves). Unreadable or newer-version copies are skipped so one
    // damaged backup does not hide the ones before it. Returns the state, or
    // null when no backup can be read.
    async restoreLatest() {
      restoreInfo = { skipped: 0, skippedUnreadable: 0, skippedFuture: 0, backup: null };
      const names = await backupNames("state");
      let skipped = 0;
      let skippedUnreadable = 0;
      let skippedFuture = 0;
      for (let i = names.length - 1; i >= 0; i--) {
        let text = null;
        try {
          text = await fs.readFile(backupDir() + "/" + names[i], "utf8");
        } catch (e) {
          skipped += 1;
          skippedUnreadable += 1;
          continue;
        }
        let parsed = null;
        try {
          parsed = JSON.parse(text);
        } catch (e) {
          parsed = null;
        }
        const kind = backupKind(parsed);
        if (kind !== "ok") {
          skipped += 1;
          if (kind === "future") skippedFuture += 1;
          else skippedUnreadable += 1;
          continue;
        }
        state = normalizeState(parsed);
        restoreInfo = { skipped, skippedUnreadable, skippedFuture, backup: names[i] };
        return state;
      }
      restoreInfo = { skipped, skippedUnreadable, skippedFuture, backup: null };
      return null;
    },
  };
  return store;
}
