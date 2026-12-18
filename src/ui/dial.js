// The dial's pointer handling: where a press lands on the circle, and what
// the panel's minutes become. The panel owns the drag state (app.dial); these
// functions read and change it.

import {
  STEP_MINUTES,
  angleForMinutes,
  angleFromPoint,
  clampMinutes,
  dialMinutesAtAngle,
  minutesFromAngle,
  stepDialAngle,
} from "../core/timer.js";

// Pointer angle around the dial centre, or null inside the dead zone around
// the tree so a stray press in the middle does not jump the dial.
export function dialRawAngle(e) {
  const p = e?.local_position;
  const b = e?.bounds;
  if (!p || !b) return null;
  const cx = b.width / 2;
  const cy = b.height / 2;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const reach = Math.min(b.width, b.height) / 2;
  if (reach <= 0 || Math.hypot(dx, dy) < reach * 0.18) return null;
  return angleFromPoint(p.x, p.y, cx, cy);
}

export function dialDown(app, e, cx) {
  // Clicking the ring gives the dial the keyboard, so the arrow keys can
  // adjust it afterwards without the panel stealing focus from the terminal.
  app.dialFocus?.focus?.();
  cx?.notify?.();
  if (app.loading || app.state.active) return;
  const raw = dialRawAngle(e);
  if (raw == null) return;
  app.dial.drag = true;
  const m = minutesFromAngle(raw);
  app.dial.angle = angleForMinutes(m);
  app.dial.lastRaw = raw;
  setMinutes(app, m, cx);
}

export function dialMove(app, e, cx) {
  if (!app.dial.drag) return;
  if (e.pressed_button !== "left") {
    commitMinutes(app, cx);
    return;
  }
  const raw = dialRawAngle(e);
  if (raw == null) return;
  app.dial.angle = stepDialAngle(app.dial.angle ?? 0, app.dial.lastRaw ?? raw, raw);
  app.dial.lastRaw = raw;
  setMinutes(app, dialMinutesAtAngle(app.dial.angle), cx);
}

export function dialUp(app, cx) {
  commitMinutes(app, cx);
}

export function setMinutes(app, minutes, cx) {
  const next = clampMinutes(minutes);
  if (next === app.minutes) return;
  app.minutes = next;
  cx.notify();
}

// Arrow keys reach the dial only while it holds the keyboard (clicked or
// already focused): one press is one 5 minute step, saved like a drag release.
export function dialKey(app, event, cx) {
  const key = String(event?.keystroke ?? event?.key ?? "");
  const steps =
    key === "left" || key === "down" || key === "arrowleft" || key === "arrowdown"
      ? -1
      : key === "right" || key === "up" || key === "arrowright" || key === "arrowup"
        ? 1
        : 0;
  if (!steps || app.loading || app.state.active) return;
  stepMinutesByKey(app, steps, cx);
  cx.stop_propagation();
}

// One keyboard step: one arrow press is one 5 minute step, saved like a drag
// release so the value survives a restart.
export function stepMinutesByKey(app, steps, cx) {
  if (app.loading || app.state.active) return;
  const next = clampMinutes(app.minutes + steps * STEP_MINUTES);
  if (next === app.minutes) return;
  app.minutes = next;
  app.state.settings.lastMinutes = next;
  app.commit(cx);
}

export function commitMinutes(app, cx) {
  if (!app.dial.drag) return;
  app.dial.drag = false;
  app.dial.angle = null;
  app.dial.lastRaw = null;
  app.state.settings.lastMinutes = clampMinutes(app.minutes);
  app.commit(cx);
}
