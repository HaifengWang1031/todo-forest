// The per-task side of the Habitica sync: one linked todo or daily is merged
// field by field against the snapshot both sides last agreed on. The local
// side wins conflicts; every successful write updates the snapshot so a pass
// stopped by its budget can resume from the next field.

import { NOTE_LIMIT, cleanRemoteId, cleanText } from "../focus/text.js";
import { DAILY_HISTORY_LIMIT, normalizeRepeat } from "../focus/recurrence.js";
import {
  dailyRemoteSnapshot,
  remoteScheduleSupported,
  scheduleFromLocal,
  schedulePatch,
  schedulesEqual,
  todoRemoteSnapshot,
} from "./habitica-mapping.js";
import { detachTask } from "./sync-state.js";
import { decide } from "./habitica-decision.js";
import { createSubMerger } from "./habitica-merge-subs.js";

const clone = (value) => JSON.parse(JSON.stringify(value));

function remoteDateMs(value, fallback) {
  const ms = Date.parse(String(value ?? ""));
  return Number.isFinite(ms) && ms > 0 ? ms : fallback;
}

export function createMerger({
  client,
  now,
  today,
  tz,
  request,
  stopFor,
  fail,
  counts,
  remoteTodos,
  remoteDailys,
}) {
  const mergeTodoSubs = createSubMerger({ client, request, stopFor, fail, counts });

  const commitLink = (task, snap, changed) => {
    if (!task.habitica) return;
    task.habitica.snapshot = clone(snap);
    if (changed) task.habitica.syncedAt = now;
  };

  const scoreToMatch = async (taskId, desiredDone) => {
    const first = await request(() => client.scoreTask(taskId, desiredDone ? "up" : "down"));
    if (first.stop || first.ok) return first;
    // Habitica answers a stale completion ("sessionOutdated") with 401; a
    // fresh read tells us whether the desired state already holds.
    if (first.error?.kind === "auth" || first.error?.kind === "validation") {
      const check = await request(() => client.getTask(taskId));
      if (check.stop) return check;
      if (check.ok) {
        if ((check.data?.completed === true) === desiredDone) return { ok: true, data: check.data, rate: check.rate };
        return first;
      }
      if (check.error?.kind === "not-found") return check;
      return first;
    }
    return first;
  };

  // Merge one scalar field. pushFn performs the remote write and returns a
  // client result; pullFn applies the remote value locally.
  const settle = async (localVal, remoteVal, baseVal, pushFn, pullFn) => {
    const action = decide(localVal, remoteVal, baseVal);
    if (action === "push" || action === "conflict") {
      const res = await pushFn();
      const stop = stopFor(res);
      if (stop) return { stop };
      counts.updated += 1;
      return { action, value: localVal };
    }
    if (action === "pull") {
      pullFn(remoteVal);
      counts.pulled += 1;
      return { action, value: remoteVal };
    }
    return { action, value: localVal };
  };

  const mergeLinkedTodo = async (todo) => {
    const link = todo.habitica;
    const rid = link.id;
    let remote = remoteTodos.get(rid);
    if (!remote) {
      // Completed todos older than Habitica's recent list are absent from
      // both fetches. A locally done task that was already done at the last
      // sync is left alone rather than unlinked.
      if (todo.done === true && link.snapshot.done === true) return null;
      const res = await request(() => client.getTask(rid));
      if (res.stop) return stopFor(res);
      if (!res.ok) {
        if (res.error?.kind === "not-found") {
          detachTask(todo);
          counts.unlinked += 1;
          return null;
        }
        return stopFor(res);
      }
      remote = res.data;
      if (!remote || typeof remote !== "object") return fail("protocol", 200, "invalid task response");
    }
    const snap = {
      text: link.snapshot.text,
      note: link.snapshot.note,
      done: link.snapshot.done === true,
      subs: (link.snapshot.subs ?? []).map((s) => ({ ...s })),
    };
    const remoteSnap = todoRemoteSnapshot(remote);
    const remoteIds = new Set();
    for (const item of Array.isArray(remote.checklist) ? remote.checklist : []) {
      const id = cleanRemoteId(item?.id);
      if (id) remoteIds.add(id);
    }

    const localText = cleanText(todo.text);
    const text = await settle(
      localText,
      remoteSnap.text,
      snap.text,
      () => request(() => client.updateTask(rid, { text: localText })),
      (value) => {
        todo.text = value;
      },
    );
    if (text.stop) return text.stop;
    if (text.action !== "none") {
      snap.text = text.value;
      commitLink(todo, snap, true);
    }

    const localNote = cleanText(todo.note, NOTE_LIMIT);
    const note = await settle(
      localNote,
      remoteSnap.note,
      snap.note,
      () => request(() => client.updateTask(rid, { notes: localNote })),
      (value) => {
        todo.note = value;
      },
    );
    if (note.stop) return note.stop;
    if (note.action !== "none") {
      snap.note = note.value;
      commitLink(todo, snap, true);
    }

    const localDone = todo.done === true;
    const done = await settle(
      localDone,
      remoteSnap.done,
      snap.done === true,
      () => scoreToMatch(rid, localDone),
      (value) => {
        todo.done = value;
        todo.doneAt = value ? remoteDateMs(remote.dateCompleted, now) : null;
      },
    );
    if (done.stop) return done.stop;
    if (done.action !== "none") {
      snap.done = done.value;
      commitLink(todo, snap, true);
    }

    const touch = () => commitLink(todo, snap, true);
    const subStop = await mergeTodoSubs(todo, rid, snap, remoteSnap, remoteIds, touch);
    if (subStop) return subStop;
    return null;
  };

  const mergeLinkedDaily = async (daily) => {
    const link = daily.habitica;
    const rid = link.id;
    const remote = remoteDailys.get(rid);
    if (!remote) {
      detachTask(daily);
      counts.unlinked += 1;
      return null;
    }
    const snap = {
      text: link.snapshot.text,
      note: link.snapshot.note,
      startDate: link.snapshot.startDate,
      repeat: normalizeRepeat(link.snapshot.repeat),
      doneDay: link.snapshot.doneDay,
      done: link.snapshot.done === true,
    };
    const remoteSnap = dailyRemoteSnapshot(remote, tz, today);

    const localText = cleanText(daily.text);
    const text = await settle(
      localText,
      remoteSnap.text,
      snap.text,
      () => request(() => client.updateTask(rid, { text: localText })),
      (value) => {
        daily.text = value;
      },
    );
    if (text.stop) return text.stop;
    if (text.action !== "none") {
      snap.text = text.value;
      commitLink(daily, snap, true);
    }

    const localNote = cleanText(daily.note, NOTE_LIMIT);
    const note = await settle(
      localNote,
      remoteSnap.note,
      snap.note,
      () => request(() => client.updateTask(rid, { notes: localNote })),
      (value) => {
        daily.note = value;
      },
    );
    if (note.stop) return note.stop;
    if (note.action !== "none") {
      snap.note = note.value;
      commitLink(daily, snap, true);
    }

    // repeat schedule; a multi-day or week-of-month rule on Habitica is
    // preserved untouched rather than overwritten with the single-day shape.
    if (remoteScheduleSupported(remote)) {
      const localSched = scheduleFromLocal(daily);
      const remoteSched = {
        startDate: remoteSnap.startDate ?? snap.startDate,
        repeat: normalizeRepeat(remoteSnap.repeat),
      };
      const baseSched = { startDate: snap.startDate, repeat: normalizeRepeat(snap.repeat) };
      const same = schedulesEqual(localSched, remoteSched);
      const localChanged = !schedulesEqual(localSched, baseSched);
      const remoteChanged = !schedulesEqual(remoteSched, baseSched);
      let action = "conflict";
      if (same) action = localChanged ? "converge" : "none";
      else if (localChanged && !remoteChanged) action = "push";
      else if (!localChanged && remoteChanged) action = "pull";
      if (action === "push" || action === "conflict") {
        const res = await request(() => client.updateTask(rid, schedulePatch(localSched, tz)));
        const stop = stopFor(res);
        if (stop) return stop;
        snap.startDate = localSched.startDate;
        snap.repeat = normalizeRepeat(localSched.repeat);
        counts.updated += 1;
        commitLink(daily, snap, true);
      } else if (action === "pull") {
        if (remoteSched.startDate) daily.startDate = remoteSched.startDate;
        daily.repeat = normalizeRepeat(remoteSched.repeat);
        snap.startDate = remoteSched.startDate ?? snap.startDate;
        snap.repeat = normalizeRepeat(remoteSched.repeat);
        counts.pulled += 1;
        commitLink(daily, snap, true);
      } else if (action === "converge") {
        snap.startDate = localSched.startDate;
        snap.repeat = normalizeRepeat(localSched.repeat);
        commitLink(daily, snap, true);
      }
    }

    // done today
    {
      const localDone = Array.isArray(daily.doneDays) && daily.doneDays.includes(today);
      const remoteDone = remoteSnap.done === true;
      const baseDone = snap.doneDay === today ? snap.done === true : false;
      const action = decide(localDone, remoteDone, baseDone);
      if (action === "push" || action === "conflict") {
        const res = await scoreToMatch(rid, localDone);
        const stop = stopFor(res);
        if (stop) return stop;
        snap.doneDay = today;
        snap.done = localDone;
        counts.updated += 1;
        commitLink(daily, snap, true);
      } else if (action === "pull") {
        const set = new Set(Array.isArray(daily.doneDays) ? daily.doneDays : []);
        if (remoteDone) set.add(today);
        else set.delete(today);
        daily.doneDays = Array.from(set)
          .filter((d) => typeof d === "string")
          .sort()
          .slice(-DAILY_HISTORY_LIMIT);
        snap.doneDay = today;
        snap.done = remoteDone;
        counts.pulled += 1;
        commitLink(daily, snap, true);
      } else if (action === "converge") {
        snap.doneDay = today;
        snap.done = localDone;
        commitLink(daily, snap, true);
      } else if (snap.doneDay !== today || snap.done !== localDone) {
        // A new day with both sides unchecked: move the baseline forward
        // without counting it as a change.
        snap.doneDay = today;
        snap.done = localDone;
        commitLink(daily, snap, false);
      }
    }
    return null;
  };

  return { mergeLinkedTodo, mergeLinkedDaily };
}
