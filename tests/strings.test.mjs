// The string tables and the wording built from them.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  KEYS,
  LANGS,
  createStrings,
  formatMinutes,
  scheduleSummary,
  scheduleText,
  timeOfDay,
  weekdayLabel,
} from "../src/strings/strings.js";
import { EN } from "../src/strings/strings-en.js";
import { ZH } from "../src/strings/strings-zh.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceFiles = [];
for (const name of fs.readdirSync(root).filter((f) => f.endsWith(".js"))) sourceFiles.push(path.join(root, name));
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".js")) sourceFiles.push(p);
  }
};
walk(path.join(root, "src"));

// Keys the views build at run time, by prefix: the table must cover each
// family completely.
const FAMILIES = {
  "tier.": 4,
  "species.": 21,
  "focus.mode.": 3,
  "ed.freq.": 4,
  "ed.everyPost.": 4,
  "set.mode.": 6,
  "set.lang.": 2,
  "habitica.err.": 10,
  "habitica.form.": 3,
};

test("both languages define the same keys, and Chinese is the default", () => {
  const zh = createStrings("zh");
  const en = createStrings("en");
  assert.deepEqual(LANGS, ["zh", "en"]);
  assert.deepEqual(Object.keys(EN).sort(), Object.keys(ZH).sort(), "no key exists in only one table");
  for (const key of KEYS) {
    assert.ok(zh.has(key), "zh is missing " + key);
    assert.ok(en.has(key), "en is missing " + key);
  }
  assert.equal(createStrings().lang, "zh");
  assert.equal(createStrings("fr").lang, "zh");
  assert.equal(zh.t("app.title"), "专注花园");
  assert.equal(en.t("app.title"), "Focus Garden");
  assert.equal(zh.t("forest.countOne", 1, "25 分钟"), "1 棵 · 25 分钟");
  assert.equal(en.t("forest.countOne", 1, "25 min"), "1 tree · 25 min");
  assert.equal(en.t("forest.count", 2, "50 min"), "2 trees · 50 min");
  assert.equal(zh.t("stats.totalOne", 1), "累计 1 棵");
  assert.equal(en.t("stats.totalOne", 1), "1 tree total");
  assert.equal(en.t("stats.total", 2), "2 trees total");
});

test("placeholders are filled by position, and an unknown key is its own name", () => {
  const L = createStrings("zh");
  assert.equal(L.t("todo.open", 3), "3 项未完成");
  assert.equal(L.t("daily.today", 1), "今日 1/{1}");
  assert.equal(L.t("nope.key"), "nope.key");
});

// The argument text of every L.t(...) call in a source file.
function tArguments(src) {
  const out = [];
  for (const m of src.matchAll(/\bt\(/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < src.length && depth > 0) {
      if (src[i] === "(") depth += 1;
      else if (src[i] === ")") depth -= 1;
      i += 1;
    }
    out.push(src.slice(m.index + m[0].length, i - 1));
  }
  return out;
}

// The quoted strings in an argument list that are not inside a nested call,
// and whether the first of them is concatenated (a key family built at run
// time, such as "tier." + tier).
function topLevelStrings(args) {
  const quoted = [];
  let depth = 0;
  let family = false;
  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (ch === '"' && depth === 0) {
      const end = args.indexOf('"', i + 1);
      quoted.push(args.slice(i + 1, end));
      if (quoted.length === 1 && args.slice(end + 1).trimStart().startsWith("+")) family = true;
      i = end;
    }
  }
  return { quoted, family };
}

test("every key the sources ask for exists, and no key in the table is unused", () => {
  const asked = new Set();
  const prefixes = new Set();
  for (const file of sourceFiles) {
    // Comments talk about keys too; only code counts.
    const src = fs
      .readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    for (const raw of tArguments(src)) {
      // What a key is compared against (kind === "focus") is not a key.
      const { quoted, family } = topLevelStrings(raw.replace(/[=!]==?\s*"[^"]*"/g, ""));
      if (family) prefixes.add(quoted[0]);
      else for (const key of quoted) asked.add(key);
    }
  }
  for (const key of asked) assert.ok(KEYS.includes(key), "unknown string key: " + key);
  for (const key of KEYS) {
    const dynamic = [...prefixes].some((p) => key.startsWith(p));
    assert.ok(asked.has(key) || dynamic, "unused string key: " + key);
  }
  for (const [prefix, count] of Object.entries(FAMILIES)) {
    const keys = KEYS.filter((k) => k.startsWith(prefix));
    assert.equal(keys.length, count, "family " + prefix);
    assert.ok(prefixes.has(prefix), "no source builds keys with the prefix " + prefix);
  }
});

test("minutes, weekdays and clock times follow the language", () => {
  const zh = createStrings("zh");
  const en = createStrings("en");
  assert.equal(formatMinutes(0, zh), "0 分钟");
  assert.equal(formatMinutes(45, zh), "45 分钟");
  assert.equal(formatMinutes(60, zh), "1 小时");
  assert.equal(formatMinutes(125, zh), "2 小时 5 分钟");
  assert.equal(formatMinutes(125, en), "2 h 5 min");
  assert.equal(weekdayLabel("2026-12-17", "2026-12-17", zh), "今天");
  assert.equal(weekdayLabel("2026-12-14", "2026-12-17", zh), "一");
  assert.equal(weekdayLabel("2026-12-14", "2026-12-17", en), "Mon");
  const ts = new Date(2026, 11, 17, 14, 5).getTime();
  assert.equal(timeOfDay(ts, zh), "14:05");
  assert.equal(timeOfDay(ts, en), "2:05 PM");
  assert.equal(timeOfDay(ts, createStrings("en")), "2:05 PM");
  assert.equal(timeOfDay("nope", zh), timeOfDay(0, zh), "an unusable time falls back to the epoch");
});

test("schedule wording covers every repeat rule in both languages", () => {
  const zh = createStrings("zh");
  const en = createStrings("en");
  assert.equal(scheduleText({ kind: "none" }, zh), "未排期");
  assert.equal(scheduleText({ kind: "daily", every: 1 }, zh), "每天");
  assert.equal(scheduleText({ kind: "daily", every: 3 }, zh), "每 3 天");
  assert.equal(scheduleText({ kind: "weekly", every: 1, days: [0, 2] }, zh), "每周一、三");
  assert.equal(scheduleText({ kind: "weekly", every: 2, days: [0, 2, 4] }, zh), "每 2 周 · 一、三、五");
  assert.equal(scheduleText({ kind: "weekly", every: 2, days: [0, 2, 4] }, en), "Every 2 weeks · Mon, Wed, Fri");
  assert.equal(scheduleText({ kind: "monthly", every: 1, monthDay: 5 }, zh), "每月 5 日");
  assert.equal(scheduleText({ kind: "monthly", every: 2, monthDay: 5 }, en), "Every 2 months · day 5");
  assert.equal(scheduleText({ kind: "yearly", every: 2, month: 12, day: 17 }, zh), "每 2 年 12 月 17 日");
  assert.equal(scheduleText(null, zh), "未排期");

  const daily = { startDate: "2026-12-17", paused: false };
  assert.equal(scheduleSummary(daily, { kind: "daily", every: 1 }, zh), "每天重复；从 2026-12-17 起");
  assert.equal(scheduleSummary({ paused: true }, { kind: "daily", every: 1 }, zh), "已暂停，不会到期");
  assert.equal(scheduleSummary(daily, { kind: "none" }, zh), "没有激活日，这条任务不会到期");
  assert.equal(
    scheduleSummary(daily, { kind: "monthly", every: 1, monthDay: 31 }, zh),
    "每月 31 日重复（当月没有这天时按月末）；从 2026-12-17 起",
  );
  assert.equal(
    scheduleSummary(daily, { kind: "yearly", every: 1, month: 2, day: 29, clamps: true }, zh),
    "每年 2 月 29 日重复（2 月 29 日不存在时按当月最后一天）；从 2026-12-17 起",
  );
  assert.equal(scheduleSummary(daily, { kind: "weekly", every: 1, days: [0, 2] }, en), "Repeats every week on Mon, Wed · from 2026-12-17");
});
