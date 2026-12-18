// Focus and break transitions: what starts, finishes or is given up, and what
// the person is told about it. The panel owns the state; these functions
// change it through app.commit so persistence, undo and repaint stay in one
// place.

import { checking, notify, playSound } from "herdr";
import { TIERS, clampMinutes } from "./plant.js";
import { createBreak, createFocus, makeSession, recoverPlan } from "./focus.js";
import { recordGrown, recordWithered } from "./stats.js";

// What to do with a timer that was running when the mod (re)started.
export function recover(app, cx) {
  const now = Date.now();
  const active = app.state.active;
  const plan = recoverPlan(active, now, app.state.settings.mode);
  if (plan.type === "grow") finishGrow(app, cx, now, active);
  else if (plan.type === "wither") {
    // The tree withered when the app was last seen, not at the moment the
    // mod restarts; keep the session on the day the person was actually there.
    const seen = active.lastSeenAt ?? active.startedAt;
    finishWither(app, cx, Math.max(active.startedAt, Math.min(now, seen)), active, plan.cause || "left");
  }
  else if (plan.type === "break-done") {
    app.state.active = null;
    app.commit(cx);
  }
}

export function startFocus(app, cx, todo = null) {
  if (checking() || app.loading || app.state.active) return;
  const now = Date.now();
  app.ui.doneCard = null;
  app.ui.confirmGiveUp = false;
  app.ui.speciesOpen = false;
  app.state.pendingTodoId = null;
  app.state.settings.lastMinutes = clampMinutes(app.minutes);
  app.state.active = createFocus({
    minutes: app.minutes,
    todoId: todo?.id ?? null,
    todoText: todo?.text ?? null,
    now,
    species: app.state.settings.species,
  });
  app.lastTickAt = now;
  app.heartbeatSaveAt = now;
  app.commit(cx);
}

export function startBreak(app, cx) {
  if (checking() || app.loading || app.state.active) return;
  const now = Date.now();
  app.ui.doneCard = null;
  app.state.active = createBreak({ now });
  app.lastTickAt = now;
  app.commit(cx);
}

export function skipBreak(app, cx) {
  if (app.state.active?.kind === "break") finishBreak(app, cx, false);
}

export function finishBreak(app, cx, natural) {
  app.state.active = null;
  app.commit(cx);
  if (!natural || checking()) return;
  const L = app.strings();
  if (app.state.settings.sound) playSound("done");
  notify({ title: L.t("notify.break.title"), body: L.t("notify.break.body"), level: "info", timeout: 7000 });
}

export function giveUp(app, cx) {
  const active = app.state.active;
  if (!active || active.kind !== "focus") return;
  if (app.state.settings.mode === "none") {
    app.state.active = null;
    app.ui.confirmGiveUp = false;
    app.commit(cx);
    if (!checking()) {
      const L = app.strings();
      notify({ title: L.t("notify.cancel.title"), body: L.t("notify.cancel.body"), level: "info", timeout: 5000 });
    }
    return;
  }
  finishWither(app, cx, Date.now(), active, "gave-up");
}

export function finishWither(app, cx, now, active, cause) {
  if (!active || active.kind !== "focus") return;
  const session = makeSession(active, now, "withered", cause);
  recordWithered(app.state, session);
  app.state.active = null;
  app.ui.confirmGiveUp = false;
  app.commit(cx);
  if (checking()) return;
  const L = app.strings();
  if (app.state.settings.sound) playSound("blocked");
  notify({
    title: L.t("notify.wither.title"),
    body: L.t(cause === "left" ? "notify.wither.left" : "notify.wither.gaveUp"),
    level: "warning",
    timeout: 8000,
  });
}

export function finishGrow(app, cx, now, active) {
  if (!active || active.kind !== "focus") return;
  // A focus that finished while the app was closed belongs to its own end
  // time (and day), not to the moment the mod happened to recover it.
  const endedAt = Math.min(now, active.endsAt);
  const session = makeSession(active, endedAt, "grown", null);
  recordGrown(app.state, session);
  app.state.active = null;
  app.ui.confirmGiveUp = false;
  const todo = active.todoId ? app.todoById(active.todoId) : null;
  app.state.pendingTodoId = todo && !todo.done ? todo.id : null;
  app.ui.doneCard = { session };
  app.commit(cx);
  if (checking()) return;
  const L = app.strings();
  if (app.state.settings.sound) playSound("done");
  const tier = L.t("tier." + (TIERS[session.tier] ? session.tier : "sapling"));
  const n = { title: L.t("notify.done.title"), body: L.t("notify.done.body", session.minutes, tier), level: "success", timeout: 9000 };
  if (app.state.pendingTodoId) {
    n.body = L.t("notify.done.bodyTodo", session.minutes, tier, todo?.text ?? L.t("notify.done.todo"));
    n.action = { name: "todo-forest.complete-pending" };
  }
  notify(n);
}
