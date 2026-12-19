// Matching, importing and creating tasks: link local tasks to unclaimed
// remote tasks with the same text, import the remaining open remote todos
// and dailies, then batch-create remote tasks for local ones still unlinked.

import { NOTE_LIMIT, cleanText, newId } from "../focus/text.js";
import { normalizeRepeat } from "../focus/recurrence.js";
import {
  dailyCreatePayload,
  dailyRemoteSnapshot,
  remoteChecklistSnapshot,
  remoteTaskId,
  scheduleFromRemote,
  todoCreatePayload,
  todoRemoteSnapshot,
} from "./habitica-mapping.js";

const CREATE_BATCH_LIMIT = 20;

function remoteDateMs(value, fallback) {
  const ms = Date.parse(String(value ?? ""));
  return Number.isFinite(ms) && ms > 0 ? ms : fallback;
}

export function createImporter({
  state,
  client,
  now,
  today,
  tz,
  request,
  stopFor,
  fail,
  labelError,
  counts,
  remoteTodos,
  remoteDailys,
  mergeTodo,
  mergeDaily,
}) {
  async function linkByText(claimed, ignored, { dailies = true } = {}) {
    for (const todo of state.todos ?? []) {
      if (todo.habitica || todo.habiticaDetached === true) continue;
      const text = cleanText(todo.text);
      if (!text) continue;
      const wantDone = todo.done === true;
      let matchId = "";
      for (const [id, raw] of remoteTodos) {
        if (claimed.has(id) || ignored.has(id)) continue;
        if (cleanText(raw.text) !== text) continue;
        const remoteDone = raw.completed === true;
        if (wantDone) {
          if (remoteDone) {
            matchId = id;
            break;
          }
          if (!matchId) matchId = id;
        } else if (!remoteDone) {
          matchId = id;
          break;
        }
      }
      if (!matchId) continue;
      const raw = remoteTodos.get(matchId);
      const remoteSnap = todoRemoteSnapshot(raw);
      const baseSubs = [];
      const localList = Array.isArray(todo.sub) ? todo.sub : [];
      const usedLocal = new Set();
      // Only paired items enter the base snapshot: an item that exists only
      // on Habitica stays out of the base, so the merge imports it instead of
      // mistaking it for a local deletion and deleting it remotely.
      for (const r of remoteSnap.subs) {
        const local = localList.find(
          (s) => !usedLocal.has(s) && !s.hid && cleanText(s.text) === r.text,
        );
        if (local) {
          local.hid = r.hid;
          usedLocal.add(local);
          baseSubs.push({ id: local.id, hid: r.hid, text: r.text, done: r.done });
        }
      }
      todo.habitica = {
        id: matchId,
        syncedAt: 0,
        snapshot: { text: remoteSnap.text, note: remoteSnap.note, done: remoteSnap.done, subs: baseSubs },
      };
      claimed.add(matchId);
      counts.linked += 1;
      const stop = await mergeTodo(todo);
      if (stop) {
        if (stop === "error") labelError?.(todo);
        return stop;
      }
    }
    if (!dailies) return null;
    for (const daily of state.dailies ?? []) {
      if (daily.habitica || daily.habiticaDetached === true) continue;
      const text = cleanText(daily.text);
      if (!text) continue;
      let matchId = "";
      for (const [id, raw] of remoteDailys) {
        if (claimed.has(id) || ignored.has(id)) continue;
        if (cleanText(raw.text) !== text) continue;
        matchId = id;
        break;
      }
      if (!matchId) continue;
      const raw = remoteDailys.get(matchId);
      const remoteSnap = dailyRemoteSnapshot(raw, tz, today);
      daily.habitica = {
        id: matchId,
        syncedAt: 0,
        snapshot: {
          text: remoteSnap.text,
          note: remoteSnap.note,
          startDate: remoteSnap.startDate ?? daily.startDate,
          repeat: normalizeRepeat(remoteSnap.repeat),
          doneDay: today,
          done: remoteSnap.done,
        },
      };
      claimed.add(matchId);
      counts.linked += 1;
      const stop = await mergeDaily(daily);
      if (stop) {
        if (stop === "error") labelError?.(daily);
        return stop;
      }
    }
    return null;
  }

  function importRemote(claimed, ignored, { dailies = true } = {}) {
    for (const [id, raw] of remoteTodos) {
      if (claimed.has(id) || ignored.has(id)) continue;
      if (raw.completed === true) continue;
      if (raw.type && raw.type !== "todo") continue;
      const snap = todoRemoteSnapshot(raw);
      if (!snap.text) continue;
      const sub = snap.subs.map((s) => ({ id: newId("s"), hid: s.hid, text: s.text, done: s.done }));
      const snapSubs = snap.subs.map((s, i) => ({
        id: sub[i].id,
        hid: s.hid,
        text: s.text,
        done: s.done,
      }));
      state.todos.push({
        id: newId("t"),
        text: snap.text,
        note: snap.note,
        sub,
        done: false,
        createdAt: remoteDateMs(raw.createdAt, now),
        doneAt: null,
        habitica: {
          id,
          syncedAt: now,
          snapshot: { text: snap.text, note: snap.note, done: false, subs: snapSubs },
        },
      });
      claimed.add(id);
      counts.imported += 1;
    }
    if (!dailies) return;
    for (const [id, raw] of remoteDailys) {
      if (claimed.has(id) || ignored.has(id)) continue;
      if (raw.type && raw.type !== "daily") continue;
      const snap = dailyRemoteSnapshot(raw, tz, today);
      if (!snap.text) continue;
      const startDate = snap.startDate ?? today;
      const repeat = normalizeRepeat(snap.repeat);
      const done = snap.done === true;
      state.dailies.push({
        id: newId("d"),
        text: snap.text,
        note: snap.note,
        createdAt: remoteDateMs(raw.createdAt, now),
        startDate,
        paused: false,
        repeat,
        doneDays: done ? [today] : [],
        sub: [],
        subDoneDay: null,
        subDoneIds: [],
        habitica: {
          id,
          syncedAt: now,
          snapshot: {
            text: snap.text,
            note: snap.note,
            startDate,
            repeat: normalizeRepeat(repeat),
            doneDay: today,
            done,
          },
        },
      });
      claimed.add(id);
      counts.imported += 1;
    }
  }

  async function createLocal({ dailies = true } = {}) {
    const pendingTodos = (state.todos ?? []).filter(
      (t) => !t.habitica && t.habiticaDetached !== true && cleanText(t.text),
    );
    for (let i = 0; i < pendingTodos.length; i += CREATE_BATCH_LIMIT) {
      const batch = pendingTodos.slice(i, i + CREATE_BATCH_LIMIT);
      const res = await request(() => client.createTasks(batch.map((t) => todoCreatePayload(t))));
      const stop = stopFor(res);
      if (stop) return stop;
      const created = Array.isArray(res.data) ? res.data : res.data && typeof res.data === "object" ? [res.data] : null;
      if (!created || created.length !== batch.length) {
        return fail("protocol", 201, "created task count mismatch");
      }
      for (let j = 0; j < batch.length; j++) {
        const todo = batch[j];
        const raw = created[j];
        const id = remoteTaskId(raw);
        if (!id) return fail("protocol", 201, "created task id missing");
        const localList = (Array.isArray(todo.sub) ? todo.sub : []).filter((s) => s && cleanText(s.text));
        const returned = remoteChecklistSnapshot(raw);
        if (returned.length < localList.length) return fail("protocol", 201, "created checklist incomplete");
        const snapSubs = [];
        for (let k = 0; k < localList.length; k++) {
          const local = localList[k];
          const item = returned[k];
          local.hid = item.hid;
          local.text = item.text;
          local.done = item.done;
          snapSubs.push({ id: local.id, hid: item.hid, text: item.text, done: item.done });
        }
        const text = cleanText(raw.text) || cleanText(todo.text);
        const note = cleanText(raw.notes ?? todo.note, NOTE_LIMIT);
        todo.habitica = {
          id,
          syncedAt: now,
          snapshot: { text, note, done: raw.completed === true, subs: snapSubs },
        };
        counts.created += 1;
      }
      for (const todo of batch) {
        if (todo.done !== true || !todo.habitica) continue;
        const res2 = await request(() => client.scoreTask(todo.habitica.id, "up"));
        const stop2 = stopFor(res2);
        if (stop2) return stop2;
        todo.habitica.snapshot.done = true;
        todo.habitica.syncedAt = now;
        counts.updated += 1;
      }
    }

    if (!dailies) return null;
    const pendingDailies = (state.dailies ?? []).filter(
      (d) => !d.habitica && d.habiticaDetached !== true && cleanText(d.text),
    );
    for (let i = 0; i < pendingDailies.length; i += CREATE_BATCH_LIMIT) {
      const batch = pendingDailies.slice(i, i + CREATE_BATCH_LIMIT);
      const res = await request(() => client.createTasks(batch.map((d) => dailyCreatePayload(d, tz))));
      const stop = stopFor(res);
      if (stop) return stop;
      const created = Array.isArray(res.data) ? res.data : res.data && typeof res.data === "object" ? [res.data] : null;
      if (!created || created.length !== batch.length) {
        return fail("protocol", 201, "created task count mismatch");
      }
      for (let j = 0; j < batch.length; j++) {
        const daily = batch[j];
        const raw = created[j];
        const id = remoteTaskId(raw);
        if (!id) return fail("protocol", 201, "created task id missing");
        const sched = scheduleFromRemote(raw, tz);
        const startDate = sched.startDate ?? daily.startDate;
        const repeat = normalizeRepeat(sched.repeat);
        const text = cleanText(raw.text) || cleanText(daily.text);
        const note = cleanText(raw.notes ?? daily.note, NOTE_LIMIT);
        const done = raw.completed === true;
        daily.habitica = {
          id,
          syncedAt: now,
          snapshot: { text, note, startDate, repeat, doneDay: today, done },
        };
        counts.created += 1;
      }
      for (const daily of batch) {
        const doneToday = Array.isArray(daily.doneDays) && daily.doneDays.includes(today);
        if (!doneToday || !daily.habitica) continue;
        const res2 = await request(() => client.scoreTask(daily.habitica.id, "up"));
        const stop2 = stopFor(res2);
        if (stop2) return stop2;
        daily.habitica.snapshot.doneDay = today;
        daily.habitica.snapshot.done = true;
        daily.habitica.syncedAt = now;
        counts.updated += 1;
      }
    }
    return null;
  }

  return { linkByText, importRemote, createLocal };
}
