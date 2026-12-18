// Every user-facing word in 专注花园 lives in one table per language: views
// call L.t("key", ...args) and hold no text, so the interface follows the
// settings language while pure modules (focus.js, plant.js, recurrence.js,
// text.js, stats.js, store.js, derive.js, undo.js) stay free of words. Chinese is the default fallback.
// The tables live in strings-zh.js and strings-en.js so each language file
// stays small; this module holds the lookup, formatting and scheduling text.

import { splitMinutes, weekdayIndex } from "../focus/stats.js";
import { ZH } from "./strings-zh.js";
import { EN } from "./strings-en.js";

const TABLES = { zh: ZH, en: EN };
const WEEKDAYS = {
  zh: ["一", "二", "三", "四", "五", "六", "日"],
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
};

export const LANGS = Object.keys(TABLES);
export const KEYS = Object.keys(ZH);

function fill(template, args) {
  if (!args.length) return template;
  return template.replace(/\{(\d+)\}/g, (match, i) => (i < args.length ? String(args[i]) : match));
}

export function createStrings(lang) {
  const code = TABLES[lang] ? lang : "zh";
  const table = TABLES[code];
  return {
    lang: code,
    weekdays: WEEKDAYS[code],
    has: (key) => key in table,
    t(key, ...args) {
      return fill(table[key] ?? ZH[key] ?? key, args);
    },
  };
}

// "1 小时 5 分钟" / "1 h 5 min": the total length of focus time.
export function formatMinutes(total, L) {
  const { hours, minutes } = splitMinutes(total);
  if (hours === 0) return L.t("fmt.minutes", minutes);
  if (minutes === 0) return L.t("fmt.hours", hours);
  return L.t("fmt.hoursMinutes", hours, minutes);
}

// Week strip label: "今天" for today, otherwise the weekday.
export function weekdayLabel(day, today, L) {
  return day === today ? L.t("week.today") : L.weekdays[weekdayIndex(day)];
}

export function timeOfDay(ts, L) {
  const d = new Date(Number(ts) || 0);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  if (L.lang !== "en") return String(h).padStart(2, "0") + ":" + m;
  return (h % 12 === 0 ? 12 : h % 12) + ":" + m + " " + L.t(h < 12 ? "fmt.am" : "fmt.pm");
}

// The short label on a daily's row, from recurrence.js's language-neutral spec.
export function scheduleText(spec, L) {
  if (!spec || spec.kind === "none") return L.t("sch.none");
  if (spec.kind === "daily") return spec.every === 1 ? L.t("sch.daily") : L.t("sch.dailyN", spec.every);
  if (spec.kind === "weekly") {
    const days = spec.days.map((i) => L.weekdays[i]).join(L.t("sch.daySep"));
    return spec.every === 1 ? L.t("sch.weekly", days) : L.t("sch.weeklyN", spec.every, days);
  }
  if (spec.kind === "monthly") {
    return spec.every === 1 ? L.t("sch.monthly", spec.monthDay) : L.t("sch.monthlyN", spec.every, spec.monthDay);
  }
  if (spec.kind === "yearly") {
    return spec.every === 1 ? L.t("sch.yearly", spec.month, spec.day) : L.t("sch.yearlyN", spec.every, spec.month, spec.day);
  }
  return L.t("sch.none");
}

// The sentence under the schedule editor: what the rule means, and from when.
export function scheduleSummary(daily, spec, L) {
  if (daily?.paused === true) return L.t("sum.paused");
  if (!spec || spec.kind === "none") return L.t("sum.none");
  let text;
  if (spec.kind === "daily") {
    text = spec.every === 1 ? L.t("sum.daily") : L.t("sum.dailyN", spec.every);
  } else if (spec.kind === "weekly") {
    const days = spec.days.map((i) => L.weekdays[i]).join(L.t("sum.daySep"));
    text = spec.every === 1 ? L.t("sum.weekly", days) : L.t("sum.weeklyN", spec.every, days);
  } else if (spec.kind === "monthly") {
    const clamp = spec.monthDay > 28;
    if (spec.every === 1) text = L.t(clamp ? "sum.monthlyClamp" : "sum.monthly", spec.monthDay);
    else text = L.t(clamp ? "sum.monthlyNClamp" : "sum.monthlyN", spec.every, spec.monthDay);
  } else {
    text = spec.every === 1 ? L.t("sum.yearly", spec.month, spec.day) : L.t("sum.yearlyN", spec.every, spec.month, spec.day);
    if (spec.clamps) text += L.t("sum.yearlyClamp", spec.month, spec.day);
  }
  if (daily?.startDate) text += L.t("sum.start", daily.startDate);
  return text;
}
