// Pure focus-session lifecycle and heartbeat helpers for the focus garden. No
// herdr or gpui imports and no user-facing words: views format their results
// through strings.js.
import { clampMinutes, cleanSpecies, tierForMinutes } from "./plant.js";
import { dayOf, newId } from "./text.js";

export const BREAK_MINUTES = 5;
export const SLEEP_GAP_MS = 20000;
export const HEARTBEAT_MS = 5000;
export const HEARTBEAT_GAP_MS = 20000;
// lastSeenAt is refreshed in memory every heartbeat tick, but writing the
// state file that often multiplies disk writes during a long focus; saving
// at most this often keeps the persisted gap under HEARTBEAT_GAP_MS.
export const HEARTBEAT_SAVE_MS = 15000;

export function createFocus({ minutes, todoId = null, todoText = null, now = Date.now(), species = "oak", rand = Math.random }) {
  const planned = clampMinutes(minutes);
  return {
    id: newId("s", now, rand),
    kind: "focus",
    todoId,
    todoText,
    plannedMinutes: planned,
    startedAt: now,
    endsAt: now + planned * 60000,
    tier: tierForMinutes(planned),
    species: cleanSpecies(species),
    lastSeenAt: now,
  };
}

export function createBreak({ now = Date.now(), rand = Math.random } = {}) {
  return {
    id: newId("b", now, rand),
    kind: "break",
    startedAt: now,
    endsAt: now + BREAK_MINUTES * 60000,
    minutes: BREAK_MINUTES,
  };
}

export function remainingMs(active, now) {
  return Math.max(0, active.endsAt - now);
}

export function progressRatio(active, now) {
  const span = active.endsAt - active.startedAt;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (now - active.startedAt) / span));
}

export function isSleepGap(prev, now, limit = SLEEP_GAP_MS) {
  return now - prev > limit;
}

// Mode "leave": Herdr losing focus withers the tree at once. A tick gap
// longer than SLEEP_GAP_MS means the machine slept; sleep is not leaving.
export function lostFocus({ mode, windowActive, windowPresent, prevTickAt, now }) {
  if (mode !== "leave") return false;
  if (!windowPresent) return false;
  if (windowActive !== false) return false;
  if (isSleepGap(prevTickAt, now)) return false;
  return true;
}

export function needsHeartbeat(active, now, interval = HEARTBEAT_MS) {
  return now - (active.lastSeenAt ?? active.startedAt) >= interval;
}

// Whether a heartbeat tick should also write the state file. lastSeenAt is
// updated every tick; only the save is throttled.
export function heartbeatSaveDue(lastSaveAt, now, interval = HEARTBEAT_SAVE_MS) {
  return now - (Number(lastSaveAt) || 0) >= interval;
}

// What to do with a persisted active session when the mod (re)starts.
export function recoverPlan(active, now, mode, gap = HEARTBEAT_GAP_MS) {
  if (!active) return { type: "none" };
  if (active.kind === "break") {
    return now >= active.endsAt ? { type: "break-done" } : { type: "continue" };
  }
  if (mode === "leave") {
    const seen = active.lastSeenAt ?? active.startedAt;
    if (now - seen > gap) return { type: "wither", cause: "left" };
  }
  if (now >= active.endsAt) return { type: "grow" };
  return { type: "continue" };
}

export function makeSession(active, now, result, cause = null) {
  return {
    id: active.id,
    kind: "focus",
    date: dayOf(now),
    startedAt: active.startedAt,
    endedAt: now,
    plannedMinutes: active.plannedMinutes,
    minutes: result === "grown" ? active.plannedMinutes : 0,
    result,
    cause,
    todoId: active.todoId ?? null,
    todoText: active.todoText ?? null,
    species: cleanSpecies(active.species),
    tier: active.tier ?? tierForMinutes(active.plannedMinutes),
  };
}
