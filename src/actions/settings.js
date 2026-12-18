// Settings domain actions: the interruption rule, sound, hidden dailies,
// language and the periodic sync period. Data tools and Habitica connection
// actions live in their own modules.

import { cleanPeriodHours } from "../habitica/sync-period.js";

export function setMode(app, mode, cx) {
  if (app.state.settings.mode === mode) return;
  app.state.settings.mode = mode;
  app.commit(cx);
}

export function toggleSound(app, cx) {
  app.state.settings.sound = !app.state.settings.sound;
  app.commit(cx);
}

export function toggleHideNotDue(app, cx) {
  app.state.settings.hideNotDue = !app.state.settings.hideNotDue;
  app.commit(cx);
}

export function setLang(app, lang, cx) {
  if (app.state.settings.lang === lang) return;
  app.state.settings.lang = lang;
  app.rebuildInputs();
  app.publishLang();
  app.commit(cx);
}

// The periodic Habitica sync period, in hours (default 24, bounds in
// sync-period.js). Refresh the planner so a shorter period can run right away.
export function setSyncPeriodHours(app, hours, cx) {
  const next = cleanPeriodHours(hours);
  if (app.state.settings.syncPeriodHours === next) return;
  app.state.settings.syncPeriodHours = next;
  app.commit(cx);
  app.autoSync?.refresh?.();
}
