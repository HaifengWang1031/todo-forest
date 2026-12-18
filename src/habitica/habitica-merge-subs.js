// Checklist sub-item merge for a linked todo: the five phases that reconcile
// local and remote checklists against the last agreed snapshot. Kept separate
// from habitica-merge.js so the task-level merge stays small and readable.

import { MAX_SUB_ITEMS, cleanText, newId } from "../core/timer.js";
import { decide } from "./habitica-decision.js";
import { cleanRemoteId } from "./sync-normalize.js";

export function createSubMerger({ client, request, stopFor, fail, counts }) {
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

  return mergeTodoSubs;
}
