// One heartbeat of the open panel: consume a toast completion request, roll
// the calendar day, and advance the active focus or break. Kept out of the
// composition root so panel.js only wires lifecycle, state, persistence, undo
// and the command loop.

import { checking, window as appWindow } from "herdr";
import { dayOf } from "../focus/text.js";
import { HEARTBEAT_MS, heartbeatSaveDue, lostFocus, needsHeartbeat } from "../focus/focus.js";
import * as sessions from "../focus/sessions.js";

export function tickPanel(app, cx) {
  if (checking()) return;
  // A toast action clicked while the panel is hidden arrives through shared
  // state; consume it even when no timer is running.
  app.consumeCompleteRequest(cx);
  const now = Date.now();
  // A new calendar day resets every daily's check mark; repaint even when no
  // timer is running so an open panel never shows yesterday's ticks.
  const today = dayOf(now);
  if (today !== app.renderDay) {
    app.renderDay = today;
    cx.notify();
  }
  const prev = app.lastTickAt || now;
  app.lastTickAt = now;
  const st = app.state;
  const active = st.active;
  if (!active) return;
  const win = appWindow();
  if (active.kind === "focus") {
    if (
      lostFocus({
        mode: st.settings.mode,
        windowActive: win?.active,
        windowPresent: !!win,
        prevTickAt: prev,
        now,
      })
    ) {
      sessions.finishWither(app, cx, now, active, "left");
      return;
    }
    if (now >= active.endsAt) {
      sessions.finishGrow(app, cx, now, active);
      return;
    }
    if (st.settings.mode === "leave" && needsHeartbeat(active, now, HEARTBEAT_MS)) {
      active.lastSeenAt = now;
      // The in-memory heartbeat stays at 5s; only the disk write is throttled
      // so a long focus does not rewrite the file every 5s.
      if (heartbeatSaveDue(app.heartbeatSaveAt, now)) {
        app.heartbeatSaveAt = now;
        app.save();
      }
    }
  } else if (active.kind === "break" && now >= active.endsAt) {
    sessions.finishBreak(app, cx, true);
    return;
  }
  if (win?.visible) cx.notify();
}
