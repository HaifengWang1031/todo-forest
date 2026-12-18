// States the tests share: a panel far larger than a person would keep, so the
// budget tests measure the paths that grow with the data.
import { dayKey } from "./helpers.mjs";

// 300 todos, 40 dailies with most of a year of history, and 90 days of
// sessions at eight a day, plus two years of monthly archive rows.
export function bigState({ todos = 300, dailies = 40, perDay = 8, days = 90 } = {}) {
  const sessions = [];
  for (let d = 0; d < days; d++) {
    const day = dayKey(-d);
    for (let i = 0; i < perDay; i++) {
      const grown = i % 4 !== 3;
      sessions.push({
        id: "s_" + d + "_" + i,
        kind: "focus",
        date: day,
        startedAt: 1,
        endedAt: 2 + i,
        plannedMinutes: 25,
        minutes: grown ? 25 : 0,
        result: grown ? "grown" : "withered",
        cause: grown ? null : "gave-up",
        todoId: null,
        todoText: null,
        species: "oak",
        tier: "sapling",
      });
    }
  }
  const doneDays = [];
  for (let d = 1; d < 200; d++) if (d % 3 !== 0) doneDays.push(dayKey(-d));
  return {
    settings: { mode: "manual", sound: true, lastMinutes: 25, lang: "zh", hideNotDue: false },
    todos: Array.from({ length: todos }, (_, i) => ({
      id: "t" + i,
      text: "待办 " + i,
      note: i % 5 === 0 ? "备注 " + i : "",
      sub: i % 4 === 0 ? [{ id: "s" + i, text: "子项 " + i, done: false }] : [],
      done: i % 3 === 0,
      createdAt: i,
      doneAt: i % 3 === 0 ? i : null,
    })),
    dailies: Array.from({ length: dailies }, (_, i) => ({
      id: "d" + i,
      text: "每日任务 " + i,
      note: "",
      createdAt: 1,
      startDate: dayKey(-200),
      paused: false,
      repeat: {
        freq: i % 3 === 0 ? "daily" : "weekly",
        every: 1,
        days: [true, true, true, true, true, true, true],
        monthDay: 14,
      },
      doneDays,
      sub: [],
      subDoneDay: null,
      subDoneIds: [],
    })),
    sessions,
    archive: Array.from({ length: 24 }, (_, i) => ({
      month: "2024-" + String(i + 1).padStart(2, "0"),
      grown: 30,
      withered: 2,
      minutes: 750,
    })),
    streak: { current: 3, longest: 40, lastDay: dayKey() },
    totals: { trees: 5000, withered: 300, minutes: 125000 },
  };
}
