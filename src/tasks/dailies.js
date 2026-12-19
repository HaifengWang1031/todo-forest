// Daily actions: add, check off for today, rename, reorder, pause, and the
// repeat schedule. recurrence.js decides what is due; this module only writes.

import { MAX_SUB_ITEMS, NOTE_LIMIT, cleanText, dayOf, newId } from "../focus/text.js";
import {
  dailyDueOnDay,
  normalizeRepeat,
  toggleDailyDay,
  toggleDailySub as nextDailySub,
} from "../focus/recurrence.js";
import { isDayKey, shiftDay } from "../focus/stats.js";
import { dailyVisible } from "../focus/derive.js";
import { ryaBlocksDaily } from "../habitica/habitica-rya.js";
import { rememberDeleted } from "../habitica/sync-state.js";
import { forgetItem } from "../actions/ui-actions.js";

export function addDaily(app, cx) {
  if (app.loading) return;
  const text = cleanText(app.dailyInput.value());
  if (!text) {
    app.dailyInput.focus();
    return;
  }
  const now = Date.now();
  const today = dayOf(now);
  app.state.dailies.unshift({
    id: newId("d", now),
    text,
    note: "",
    createdAt: now,
    startDate: today,
    paused: false,
    repeat: normalizeRepeat({ monthDay: Number(today.slice(8, 10)) }),
    doneDays: [],
    sub: [],
    subDoneDay: null,
    subDoneIds: [],
  });
  app.dailyInput.set_value("");
  app.dailyInput.focus();
  app.commit(cx);
}

export function toggleDaily(app, id, cx) {
  const d = app.dailyById(id);
  if (!d || ryaBlocksDaily(app.state, d, app.habiticaController?.habitica?.status === "ready")) return;
  const now = Date.now();
  // Only a daily that is due today can be checked off.
  if (!dailyDueOnDay(d, dayOf(now))) return;
  d.doneDays = toggleDailyDay(d.doneDays, now);
  app.commit(cx);
}

export function deleteDaily(app, id, cx) {
  const d = app.dailyById(id);
  if (!d) return;
  app.mutate(
    app.strings().t("undo.deletedDaily", d.text),
    () => {
      rememberDeleted(app.state, d);
      app.state.dailies = app.state.dailies.filter((x) => x.id !== id);
      forgetItem(app, "daily", id);
    },
    cx,
  );
}

// Up or down among the dailies the list shows.
export function moveDaily(app, id, delta, cx) {
  const today = dayOf(Date.now());
  const hide = app.state.settings.hideNotDue;
  const rows = app.dailyRows(today).filter((r) => dailyVisible(r, hide));
  const i = rows.findIndex((r) => r.daily.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= rows.length) return;
  const list = app.state.dailies;
  const a = list.indexOf(rows[i].daily);
  const b = list.indexOf(rows[j].daily);
  [list[a], list[b]] = [list[b], list[a]];
  app.commit(cx);
}

function editRepeat(app, id, cx, change) {
  const d = app.dailyById(id);
  if (!d) return;
  d.repeat = normalizeRepeat(change(normalizeRepeat(d.repeat)));
  app.commit(cx);
}

export function setDailyFreq(app, id, freq, cx) {
  editRepeat(app, id, cx, (rep) => ({ ...rep, freq }));
}

export function stepDailyEvery(app, id, delta, cx) {
  editRepeat(app, id, cx, (rep) => ({ ...rep, every: rep.every + delta }));
}

export function toggleDailyWeekday(app, id, index, cx) {
  editRepeat(app, id, cx, (rep) => {
    const days = rep.days.slice();
    days[index] = !days[index];
    return { ...rep, days };
  });
}

export function stepDailyMonthDay(app, id, delta, cx) {
  editRepeat(app, id, cx, (rep) => ({ ...rep, monthDay: rep.monthDay + delta }));
}

export function shiftDailyStart(app, id, delta, cx) {
  const d = app.dailyById(id);
  if (!d) return;
  const from = isDayKey(d.startDate) ? d.startDate : dayOf(Date.now());
  d.startDate = shiftDay(from, delta);
  app.commit(cx);
}

export function resetDailyStart(app, id, cx) {
  const d = app.dailyById(id);
  if (!d) return;
  const today = dayOf(Date.now());
  if (d.startDate === today) return;
  d.startDate = today;
  app.commit(cx);
}

export function setDailyPaused(app, id, paused, cx) {
  const d = app.dailyById(id);
  if (!d || d.paused === paused) return;
  d.paused = paused;
  app.commit(cx);
}

export function renameDaily(app, id, text, cx) {
  const d = app.dailyById(id);
  const next = cleanText(text);
  if (!d || !next || next === d.text) return;
  app.mutate(
    app.strings().t("undo.renamed", next),
    () => {
      d.text = next;
    },
    cx,
  );
}

export function setDailyNote(app, id, text, cx) {
  const d = app.dailyById(id);
  if (!d) return;
  const note = cleanText(text, NOTE_LIMIT);
  if (note === (d.note ?? "")) return;
  d.note = note;
  app.commit(cx);
}

export function addDailySub(app, id, text, cx) {
  const d = app.dailyById(id);
  const clean = cleanText(text);
  if (!d || !clean || (d.sub?.length ?? 0) >= MAX_SUB_ITEMS) return;
  d.sub = [...(d.sub ?? []), { id: newId("s"), text: clean, done: false }];
  app.commit(cx);
}

// A daily's sub-items are checked per day and reset with it, and only on a
// day the daily is due.
export function toggleDailySub(app, id, subId, cx) {
  const d = app.dailyById(id);
  if (!d || ryaBlocksDaily(app.state, d, app.habiticaController?.habitica?.status === "ready")) return;
  const now = Date.now();
  if (!dailyDueOnDay(d, dayOf(now))) return;
  Object.assign(d, nextDailySub(d, subId, now));
  app.commit(cx);
}

export function deleteDailySub(app, id, subId, cx) {
  const d = app.dailyById(id);
  const sub = d?.sub?.find((s) => s.id === subId);
  if (!sub) return;
  app.mutate(
    app.strings().t("undo.deletedSub", sub.text),
    () => {
      d.sub = d.sub.filter((s) => s.id !== subId);
      d.subDoneIds = (d.subDoneIds ?? []).filter((x) => x !== subId);
    },
    cx,
  );
}
