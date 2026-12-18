// The per-task side of the Habitica sync: one linked todo or daily is merged
// field by field against the snapshot both sides last agreed on. The local
// side wins conflicts; every successful write updates the snapshot so a pass
// stopped by its budget can resume from the next field.

import {
  DAILY_HISTORY_LIMIT,
  MAX_SUB_ITEMS,
  NOTE_LIMIT,
  cleanText,
  newId,
  normalizeRepeat,
} from "./timer.js";
import {
  dailyRemoteSnapshot,
  remoteScheduleSupported,
  scheduleFromLocal,
  schedulePatch,
  schedulesEqual,
  todoRemoteSnapshot,
} from "./habitica-mapping.js";
import { detachTask } from "./sync-state.js";
import { cleanRemoteId } from "./sync-normalize.js";

const clone = (value) => JSON.parse(JSON.stringify(value));

function remoteDateMs(value, fallback) {
  const ms = Date.parse(String(value ?? ""));
  return Number.isFinite(ms) && ms > 0 ? ms : fallback;
}

// What one side did relative to the last agreed snapshot: push, pull,
// converge (both made the same change), none, or a conflict (both diverged;
// the local side wins).
export function decide(local, remote, base) {
  if (local === remote) return local === base ? "none" : "converge";
  const localChanged = local !== base;
  const remoteChanged = remote !== base;
  if (localChanged && !remoteChanged) return "push";
  if (!localChanged && remoteChanged) return "pull";
  return "conflict";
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

  // Shared helpers for one todo's checklist merge. Each stage below gets this
  // context, so the five phases stay small and read top to bottom.
  const makeSubContext = (todo, rid, snap, remoteSnap, remoteIds, touch) => {
    const localList = () => (Array.isArray(todo.sub) ? todo.sub : []);
    const remoteByHid = new Map();
    for (const r of remoteSnap.subs) remoteByHid.set(r.hid, { ...r });
    const findLocalForBase = (b) => {
      const list = localList();
      const byId = b.id ? list.find((s) => s.id === b.id) : null;
      if (byId) return byId;
      return b.hid ? list.find((s) => cleanRemoteId(s.hid) === b.hid) ?? null : null;
    };
    const removeBase = (b) => {
      const i = snap.subs.indexOf(b);
      if (i >= 0) snap.subs.splice(i, 1);
    };
    const replaceBase = (b, next) => {
      const i = snap.subs.indexOf(b);
      if (i >= 0) snap.subs[i] = next;
    };
    const createRemote = async (local, text, done) => {
      const res = await request(() => client.addChecklistItem(rid, { text, completed: done }));
      const stop = stopFor(res);
      if (stop) return stop;
      const checklist = Array.isArray(res.data?.checklist) ? res.data.checklist : [];
      const added = checklist.find((item) => {
        const id = cleanRemoteId(item?.id);
        return id && !remoteIds.has(id);
      });
      const newHid = cleanRemoteId(added?.id);
      if (!newHid) return fail("protocol", 200, "checklist item id missing");
      remoteIds.add(newHid);
      const item = {
        hid: newHid,
        text: cleanText(added?.text ?? text),
        done: typeof added?.completed === "boolean" ? added.completed : done,
      };
      remoteByHid.set(newHid, item);
      local.hid = newHid;
      return item;
    };
    return {
      todo,
      rid,
      snap,
      remoteSnap,
      remoteIds,
      touch,
      localList,
      remoteByHid,
      findLocalForBase,
      removeBase,
      replaceBase,
      createRemote,
    };
  };

  // 1. Local deletions of snapshot items.
  const syncRemovedLocalSubs = async (ctx) => {
    const { rid, snap, remoteByHid, findLocalForBase, removeBase, touch } = ctx;
    for (const b of [...snap.subs]) {
      if (!snap.subs.includes(b)) continue;
      if (findLocalForBase(b)) continue;
      if (remoteByHid.has(b.hid)) {
        const res = await request(() => client.deleteChecklistItem(rid, b.hid));
        if (res.stop) return stopFor(res);
        if (!res.ok && res.error?.kind !== "not-found") return stopFor(res);
        remoteByHid.delete(b.hid);
        counts.updated += 1;
      }
      removeBase(b);
      touch();
    }
    return null;
  };

  // 2. Items removed remotely while still present locally.
  const recreateRemotelyDeletedSubs = async (ctx) => {
    const { todo, snap, remoteByHid, localList, findLocalForBase, removeBase, replaceBase, createRemote, touch } = ctx;
    for (const b of [...snap.subs]) {
      if (!snap.subs.includes(b)) continue;
      const local = findLocalForBase(b);
      if (!local || remoteByHid.has(b.hid)) continue;
      const localText = cleanText(local.text);
      const localDone = local.done === true;
      const localChanged = localText !== b.text || localDone !== b.done;
      if (!localChanged) {
        todo.sub = localList().filter((s) => s !== local);
        removeBase(b);
        counts.pulled += 1;
        touch();
      } else {
        const item = await createRemote(local, localText, localDone);
        if (typeof item === "string") return item;
        replaceBase(b, { id: local.id, hid: item.hid, text: item.text, done: item.done });
        local.text = item.text;
        local.done = item.done;
        counts.updated += 1;
        touch();
      }
    }
    return null;
  };

  // 3. Items on both sides: per-field three-way merge, local wins conflicts.
  const mergeCommonSubs = async (ctx) => {
    const { rid, snap, remoteByHid, findLocalForBase, replaceBase, touch } = ctx;
    for (const b of [...snap.subs]) {
      if (!snap.subs.includes(b)) continue;
      const local = findLocalForBase(b);
      if (!local) continue;
      const remote = remoteByHid.get(b.hid);
      if (!remote) continue;
      if (cleanRemoteId(local.hid) !== b.hid) local.hid = b.hid;
      const localText = cleanText(local.text);
      const localDone = local.done === true;
      const actText = decide(localText, remote.text, b.text);
      const actDone = decide(localDone, remote.done, b.done);
      const pushText = actText === "push" || actText === "conflict";
      const pushDone = actDone === "push" || actDone === "conflict";
      const pullText = actText === "pull";
      const pullDone = actDone === "pull";
      const finalText = pullText ? remote.text : localText;
      const finalDone = pullDone ? remote.done : localDone;
      if (pushText || pushDone) {
        const patch = {};
        if (pushText) patch.text = localText;
        if (pushDone) patch.completed = localDone;
        const res = await request(() => client.updateChecklistItem(rid, b.hid, patch));
        const stop = stopFor(res);
        if (stop) return stop;
        remoteByHid.set(b.hid, { hid: b.hid, text: finalText, done: finalDone });
        if (pullText) local.text = remote.text;
        if (pullDone) local.done = remote.done;
        replaceBase(b, { id: local.id, hid: b.hid, text: finalText, done: finalDone });
        counts.updated += 1;
        if (pullText || pullDone) counts.pulled += 1;
        touch();
      } else if (pullText || pullDone) {
        if (pullText) local.text = remote.text;
        if (pullDone) local.done = remote.done;
        replaceBase(b, { id: local.id, hid: b.hid, text: finalText, done: finalDone });
        counts.pulled += 1;
        touch();
      } else if (finalText !== b.text || finalDone !== b.done) {
        replaceBase(b, { id: local.id, hid: b.hid, text: finalText, done: finalDone });
        touch();
      }
    }
    return null;
  };

  // 4. Local additions not yet on Habitica.
  const pushLocalAddedSubs = async (ctx) => {
    const { rid, snap, remoteByHid, localList, createRemote, touch } = ctx;
    for (const local of [...localList()]) {
      if (!localList().includes(local)) continue;
      const hid = cleanRemoteId(local.hid);
      const inBase = snap.subs.some((b) => (local.id && b.id === local.id) || (hid && b.hid === hid));
      if (inBase) continue;
      const localText = cleanText(local.text);
      if (!localText) continue;
      const localDone = local.done === true;
      if (hid && remoteByHid.has(hid)) {
        const remote = remoteByHid.get(hid);
        if (remote.text !== localText || remote.done !== localDone) {
          const res = await request(() =>
            client.updateChecklistItem(rid, hid, { text: localText, completed: localDone }),
          );
          const stop = stopFor(res);
          if (stop) return stop;
          remoteByHid.set(hid, { hid, text: localText, done: localDone });
          counts.updated += 1;
        }
        snap.subs.push({ id: local.id, hid, text: localText, done: localDone });
        touch();
        continue;
      }
      const item = await createRemote(local, localText, localDone);
      if (typeof item === "string") return item;
      snap.subs.push({ id: local.id, hid: item.hid, text: item.text, done: item.done });
      local.text = item.text;
      local.done = item.done;
      counts.updated += 1;
      touch();
    }
    return null;
  };

  // 5. Remote additions imported as local sub-items.
  const pullRemoteAddedSubs = async (ctx) => {
    const { todo, snap, remoteByHid, localList, touch } = ctx;
    for (const remote of [...remoteByHid.values()]) {
      if (!remoteByHid.has(remote.hid)) continue;
      if (snap.subs.some((b) => b.hid === remote.hid)) continue;
      if (localList().some((s) => cleanRemoteId(s.hid) === remote.hid)) continue;
      if (localList().length >= MAX_SUB_ITEMS) continue;
      const sub = { id: newId("s"), hid: remote.hid, text: remote.text, done: remote.done };
      todo.sub = [...localList(), sub];
      snap.subs.push({ id: sub.id, hid: remote.hid, text: remote.text, done: remote.done });
      counts.pulled += 1;
      touch();
    }
    return null;
  };

  const mergeTodoSubs = async (todo, rid, snap, remoteSnap, remoteIds, touch) => {
    const ctx = makeSubContext(todo, rid, snap, remoteSnap, remoteIds, touch);
    const stages = [
      syncRemovedLocalSubs,
      recreateRemotelyDeletedSubs,
      mergeCommonSubs,
      pushLocalAddedSubs,
      pullRemoteAddedSubs,
    ];
    for (const stage of stages) {
      const stop = await stage(ctx);
      if (stop) return stop;
    }
    return null;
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
