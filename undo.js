// One step of undo for the destructive actions (delete, clear, rename,
// restore). The entry is a JSON snapshot of the whole state taken just before
// the change; it is offered for UNDO_TTL_MS and then simply lapses.

export const UNDO_TTL_MS = 12000;

export function createUndo({ ttl = UNDO_TTL_MS } = {}) {
  let entry = null;
  return {
    push(state, label, now = Date.now()) {
      entry = { text: JSON.stringify(state), label, at: now };
    },
    current(now = Date.now()) {
      return entry && now - entry.at <= ttl ? entry : null;
    },
    pop() {
      const e = entry;
      entry = null;
      return e;
    },
    clear() {
      entry = null;
    },
  };
}

// Rebuild the state an entry describes. The timer keeps its current values:
// a session that started or finished after the snapshot is neither rolled
// back nor lost, and a finished session missing from the snapshot is kept.
// An optional preserve hook lets the caller keep live domain bookkeeping
// (for Habitica sync metadata see sync-state.js's preserveUndoSync) while the
// content itself is restored; without a hook the snapshot is restored as-is.
export function applyUndo(entry, current, preserve = null) {
  let snap;
  try {
    snap = JSON.parse(entry.text);
  } catch (e) {
    return null;
  }
  if (!snap || typeof snap !== "object") return null;
  const seen = new Set((Array.isArray(snap.sessions) ? snap.sessions : []).map((s) => s && s.id));
  const extra = (Array.isArray(current.sessions) ? current.sessions : []).filter((s) => s && !seen.has(s.id));
  const restored = {
    ...snap,
    active: current.active,
    pendingTodoId: current.pendingTodoId,
    sessions: [...(Array.isArray(snap.sessions) ? snap.sessions : []), ...extra],
  };
  return typeof preserve === "function" ? preserve(restored, snap, current) : restored;
}
