import test from "node:test";
import assert from "node:assert/strict";
import {
  TIERS,
  TIER_KEYS,
  MIN_MINUTES,
  MAX_MINUTES,
  STEP_MINUTES,
  DIAL_TICKS,
  DIAL_STEP_DEG,
  clampMinutes,
  tierForMinutes,
  tierSize,
  dialPlant,
  stageForRatio,
  tierForStage,
  plantArtForTier,
  SPECIES_IDS,
  cleanSpecies,
  plantArt,
  plantWitheredArt,
  angleForMinutes,
  minutesFromAngle,
  angleFromPoint,
  signedAngleDelta,
  stepDialAngle,
  dialMinutesAtAngle,
} from "../src/focus/plant.js";
import {
  TEXT_LIMIT,
  NOTE_LIMIT,
  MAX_SUB_ITEMS,
  cleanText,
  formatClock,
  dayOf,
  newId,
} from "../src/focus/text.js";
import {
  DAILY_HISTORY_LIMIT,
  REPEAT_FREQS,
  REPEAT_EVERY_MAX,
  WEEKDAY_COUNT,
  dailyDone,
  dailyDue,
  dailyDueOnDay,
  dailyStreak,
  toggleDailyDay,
  normalizeRepeat,
  dailyScheduleSpec,
  dailySignature,
  normalizeSub,
  dailySubDone,
  toggleDailySub,
} from "../src/focus/recurrence.js";
import {
  createFocus,
  createBreak,
  remainingMs,
  progressRatio,
  lostFocus,
  isSleepGap,
  needsHeartbeat,
  heartbeatSaveDue,
  HEARTBEAT_SAVE_MS,
  recoverPlan,
  makeSession,
} from "../src/focus/focus.js";
import {
  shiftDay, isDayKey, weekdayIndex, daysInMonth, monthKey, recordGrown, recordWithered, displayStreak, lastDays,
  sessionsOn, groupByDay, daySummary, splitMinutes, foldSessions,
} from "../src/focus/stats.js";

const at = (y, m, d, h = 12, mi = 0, s = 0) => new Date(y, m - 1, d, h, mi, s).getTime();
const rep = (freq, extra = {}) => ({ freq, every: 1, days: [true, true, true, true, true, true, true], monthDay: 1, ...extra });
const daily = (extra = {}) => ({ startDate: "2026-12-14", repeat: rep("daily"), doneDays: [], ...extra });

// ---- dial -----------------------------------------------------------------------

test("dial constants cover 5 to 180 minutes in 5 minute steps", () => {
  assert.equal(MIN_MINUTES, 5);
  assert.equal(MAX_MINUTES, 180);
  assert.equal(STEP_MINUTES, 5);
  assert.equal(DIAL_TICKS, 36);
  assert.equal(DIAL_STEP_DEG, 10);
});

test("clampMinutes snaps to the 5 minute grid and clamps to 5..180", () => {
  assert.equal(clampMinutes(25), 25);
  assert.equal(clampMinutes(27), 25);
  assert.equal(clampMinutes(28), 30);
  assert.equal(clampMinutes(3), 5);
  assert.equal(clampMinutes(0), 5);
  assert.equal(clampMinutes(-40), 5);
  assert.equal(clampMinutes(183), 180);
  assert.equal(clampMinutes(999), 180);
  assert.equal(clampMinutes(NaN), 25);
  assert.equal(clampMinutes("abc"), 25);
  assert.equal(clampMinutes("65"), 65);
});

test("cleanText collapses whitespace and clips by code point", () => {
  assert.equal(cleanText("  hello   world\n"), "hello world");
  assert.equal(cleanText(""), "");
  assert.equal(cleanText(null), "");
  assert.equal(cleanText("a".repeat(200)).length, TEXT_LIMIT);
  assert.equal(cleanText("a".repeat(200), NOTE_LIMIT).length, NOTE_LIMIT);
  // Surrogate pairs are not split in half.
  assert.equal(cleanText("🌳🌳🌳", 2), "🌳🌳");
  assert.equal(cleanText("abc", 0), TEXT_LIMIT > 0 ? "abc" : "");
});

test("tierForMinutes follows dial thresholds and tiers carry sizes", () => {
  assert.equal(tierForMinutes(5), "seedling");
  assert.equal(tierForMinutes(20), "seedling");
  assert.equal(tierForMinutes(25), "sapling");
  assert.equal(tierForMinutes(35), "sapling");
  assert.equal(tierForMinutes(40), "big");
  assert.equal(tierForMinutes(55), "big");
  assert.equal(tierForMinutes(60), "ancient");
  assert.equal(tierForMinutes(180), "ancient");
  assert.equal(tierForMinutes(NaN), "sapling");
  assert.equal(tierForMinutes("abc"), "sapling");
  assert.deepEqual(TIER_KEYS, ["seedling", "sapling", "big", "ancient"]);
  assert.deepEqual(Object.keys(TIERS), TIER_KEYS);
  assert.equal(tierSize("seedling"), 40);
  assert.equal(tierSize("sapling"), 52);
  assert.equal(tierSize("big"), 64);
  assert.equal(tierSize("ancient"), 78);
  assert.equal(tierSize("nope"), 52);
});

test("dialPlant picks the specimen tier and grows its size across each band", () => {
  assert.deepEqual(dialPlant(5), { tier: "seedling", size: 40 });
  assert.deepEqual(dialPlant(20), { tier: "seedling", size: 48 });
  assert.deepEqual(dialPlant(25), { tier: "sapling", size: 50 });
  assert.deepEqual(dialPlant(35), { tier: "sapling", size: 60 });
  assert.deepEqual(dialPlant(40), { tier: "big", size: 62 });
  assert.deepEqual(dialPlant(55), { tier: "big", size: 74 });
  assert.deepEqual(dialPlant(60), { tier: "ancient", size: 76 });
  assert.deepEqual(dialPlant(180), { tier: "ancient", size: 82 });
  let prev = 0;
  for (let m = 5; m <= 180; m += 5) {
    const p = dialPlant(m);
    assert.ok(p.size >= prev, "size grows with minutes at " + m);
    prev = p.size;
  }
  assert.deepEqual(dialPlant(NaN), { tier: "sapling", size: 50 });
  assert.deepEqual(dialPlant(999), { tier: "ancient", size: 82 });
});

test("focus stages and tiers map to the tinted plant drawings", () => {
  assert.equal(stageForRatio(0), 1);
  assert.equal(stageForRatio(0.14), 1);
  assert.equal(stageForRatio(0.15), 2);
  assert.equal(stageForRatio(0.35), 3);
  assert.equal(stageForRatio(0.6), 4);
  assert.equal(stageForRatio(0.85), 5);
  assert.equal(stageForRatio(1), 5);
  assert.equal(tierForStage(1), "seedling");
  assert.equal(tierForStage(2), "seedling");
  assert.equal(tierForStage(3), "sapling");
  assert.equal(tierForStage(4), "big");
  assert.equal(tierForStage(5), "ancient");
  assert.equal(tierForStage(99), "ancient");
  assert.equal(tierForStage(0), "seedling");
  assert.equal(tierForStage("x"), "seedling");
  assert.equal(plantArtForTier("seedling"), "mods/todo-forest/art/plant-seedling.svg");
  assert.equal(plantArtForTier("sapling"), "mods/todo-forest/art/plant-sapling.svg");
  assert.equal(plantArtForTier("big"), "mods/todo-forest/art/plant-tree.svg");
  assert.equal(plantArtForTier("ancient"), "mods/todo-forest/art/plant-ancient.svg");
  assert.equal(plantArtForTier("unknown"), "mods/todo-forest/art/plant-tree.svg");
});

test("species catalog maps every tree to its five stage drawings", () => {
  assert.deepEqual(SPECIES_IDS, [
    "botanical",
    "geometric",
    "storybook",
    "folk",
    "conifer",
    "almanac",
    "dream",
    "papercut",
    "pine",
    "willow",
    "baobab",
    "ginkgo",
    "maple",
    "cherry",
    "wisteria",
    "bamboo",
    "sunflower",
    "ghost",
    "moon",
    "treehouse",
    "oak",
  ]);
  assert.equal(cleanSpecies("dream"), "dream");
  assert.equal(cleanSpecies("oak"), "oak");
  for (const bad of ["nope", "", null, undefined, 7]) assert.equal(cleanSpecies(bad), "oak");
  const prefix = "mods/todo-forest/art/plants/almanac/plant-";
  assert.equal(plantArt("seedling", "almanac"), prefix + "seedling.svg");
  assert.equal(plantArt("sapling", "almanac"), prefix + "sapling.svg");
  assert.equal(plantArt("big", "almanac"), prefix + "tree.svg");
  assert.equal(plantArt("ancient", "almanac"), prefix + "ancient.svg");
  assert.equal(plantArt("unknown", "almanac"), prefix + "tree.svg");
  assert.equal(plantArt("big", "nope"), "mods/todo-forest/art/plant-tree.svg");
  assert.equal(plantWitheredArt("almanac"), prefix + "withered.svg");
  assert.equal(plantArt("big", "pine"), "mods/todo-forest/art/plants/pine/plant-tree.svg");
  assert.equal(plantArt("ancient", "wisteria"), "mods/todo-forest/art/plants/wisteria/plant-ancient.svg");
  assert.equal(plantWitheredArt("treehouse"), "mods/todo-forest/art/plants/treehouse/plant-withered.svg");
  assert.equal(cleanSpecies("treehouse"), "treehouse");
  assert.equal(plantWitheredArt(), "mods/todo-forest/art/plant-withered.svg");
  assert.equal(plantWitheredArt("nope"), "mods/todo-forest/art/plant-withered.svg");
  assert.equal(plantArt("sapling"), "mods/todo-forest/art/plant-sapling.svg");
});

test("angleForMinutes maps 5..180 to 0..350 degrees clockwise from the top", () => {
  assert.equal(angleForMinutes(5), 0);
  assert.equal(angleForMinutes(25), 40);
  assert.equal(angleForMinutes(95), 180);
  assert.equal(angleForMinutes(180), 350);
  assert.equal(angleForMinutes(999), 350);
  assert.equal(angleForMinutes(1), 0);
});

test("minutesFromAngle picks the nearest dial stop and wraps at the top", () => {
  assert.equal(minutesFromAngle(0), 5);
  assert.equal(minutesFromAngle(4), 5);
  assert.equal(minutesFromAngle(6), 10);
  assert.equal(minutesFromAngle(90), 50);
  assert.equal(minutesFromAngle(180), 95);
  assert.equal(minutesFromAngle(350), 180);
  assert.equal(minutesFromAngle(355), 5);
  assert.equal(minutesFromAngle(-10), 180);
  assert.equal(minutesFromAngle(720), 5);
  assert.equal(minutesFromAngle(NaN), 25);
  for (let m = 5; m <= 180; m += 5) assert.equal(minutesFromAngle(angleForMinutes(m)), m);
});

test("angleFromPoint measures clockwise from 12 o'clock", () => {
  assert.equal(angleFromPoint(0, -10, 0, 0), 0);
  assert.equal(angleFromPoint(10, 0, 0, 0), 90);
  assert.equal(angleFromPoint(0, 10, 0, 0), 180);
  assert.equal(angleFromPoint(-10, 0, 0, 0), 270);
});

test("signedAngleDelta takes the short way around", () => {
  assert.equal(signedAngleDelta(350, 10), 20);
  assert.equal(signedAngleDelta(10, 350), -20);
  assert.equal(signedAngleDelta(0, 180), 180);
  assert.equal(signedAngleDelta(0, 190), -170);
  assert.equal(signedAngleDelta(90, 90), 0);
});

test("stepDialAngle stops hard at 5 and 180 minutes", () => {
  assert.equal(stepDialAngle(0, 350, 10), 20);
  assert.equal(stepDialAngle(0, 5, 355), 0);
  assert.equal(stepDialAngle(350, 340, 0), 350);
  assert.equal(stepDialAngle(180, 170, 190), 200);
  assert.equal(stepDialAngle(10, 10, 10), 10);
});

test("dialMinutesAtAngle maps unwrapped 0..350 degrees and clamps", () => {
  assert.equal(dialMinutesAtAngle(0), 5);
  assert.equal(dialMinutesAtAngle(350), 180);
  assert.equal(dialMinutesAtAngle(360), 180);
  assert.equal(dialMinutesAtAngle(-20), 5);
  assert.equal(dialMinutesAtAngle(175), 95);
  assert.equal(dialMinutesAtAngle(4), 5);
  assert.equal(dialMinutesAtAngle(346), 180);
  assert.equal(dialMinutesAtAngle(NaN), 5);
});

test("formatClock rounds up and clamps at zero", () => {
  assert.equal(formatClock(0), "00:00");
  assert.equal(formatClock(-5), "00:00");
  assert.equal(formatClock(1), "00:01");
  assert.equal(formatClock(60000), "01:00");
  assert.equal(formatClock(61000), "01:01");
  assert.equal(formatClock(3599999), "60:00");
  assert.equal(formatClock(25 * 60000), "25:00");
});

// ---- sessions -------------------------------------------------------------------

test("createFocus builds a bound 65 minute ancient session", () => {
  const now = at(2026, 12, 17, 9, 30);
  const s = createFocus({ minutes: 65, todoId: "t1", todoText: "写报告", now, rand: () => 0.5 });
  assert.equal(s.kind, "focus");
  assert.equal(s.plannedMinutes, 65);
  assert.equal(s.tier, "ancient");
  assert.equal(s.todoId, "t1");
  assert.equal(s.todoText, "写报告");
  assert.equal(s.startedAt, now);
  assert.equal(s.endsAt, now + 65 * 60000);
  assert.equal(s.lastSeenAt, now);
  assert.ok(s.id.startsWith("s_"));
});

test("createFocus snaps minutes onto the dial grid", () => {
  assert.equal(createFocus({ minutes: 27 }).plannedMinutes, 25);
  assert.equal(createFocus({ minutes: 999 }).plannedMinutes, 180);
  assert.equal(createFocus({ minutes: 0 }).plannedMinutes, 5);
});

test("createFocus and makeSession carry the chosen species and fall back to oak", () => {
  const now = at(2026, 12, 17, 9, 30);
  assert.equal(createFocus({ minutes: 25, now }).species, "oak");
  const dream = createFocus({ minutes: 25, now, species: "dream" });
  assert.equal(dream.species, "dream");
  assert.equal(createFocus({ minutes: 25, now, species: "evil" }).species, "oak");
  assert.equal(makeSession(dream, now + 25 * 60000, "grown").species, "dream");
  assert.equal(makeSession(createFocus({ minutes: 25, now }), now + 25 * 60000, "grown").species, "oak");
  const { species: omitted, ...legacy } = dream;
  assert.equal(omitted, "dream");
  assert.equal(makeSession(legacy, now + 25 * 60000, "grown").species, "oak");
  assert.equal(makeSession({ ...legacy, species: "evil" }, now + 25 * 60000, "withered", "left").species, "oak");
});

test("createBreak is 5 minutes and has no todo", () => {
  const now = at(2026, 12, 17, 9, 30);
  const b = createBreak({ now });
  assert.equal(b.kind, "break");
  assert.equal(b.minutes, 5);
  assert.equal(b.endsAt, now + 5 * 60000);
  assert.equal(b.todoId, undefined);
});

test("remainingMs and progressRatio clamp", () => {
  const now = at(2026, 12, 17, 9, 0);
  const s = createFocus({ minutes: 25, now });
  assert.equal(remainingMs(s, now), 25 * 60000);
  assert.equal(remainingMs(s, now + 60 * 60000), 0);
  assert.equal(progressRatio(s, now), 0);
  assert.equal(progressRatio(s, now + 12.5 * 60000), 0.5);
  assert.equal(progressRatio(s, now + 60 * 60000), 1);
  assert.equal(progressRatio({ startedAt: now, endsAt: now }, now), 1);
});

test("lostFocus: only in leave mode, not on sleep gap, not without a window", () => {
  const now = at(2026, 12, 17, 9, 0);
  const base = { mode: "leave", windowActive: false, windowPresent: true, prevTickAt: now - 1000, now };
  assert.equal(lostFocus(base), true);
  assert.equal(lostFocus({ ...base, mode: "manual" }), false);
  assert.equal(lostFocus({ ...base, mode: "none" }), false);
  assert.equal(lostFocus({ ...base, windowActive: true }), false);
  assert.equal(lostFocus({ ...base, windowPresent: false }), false);
  assert.equal(lostFocus({ ...base, prevTickAt: now - 60000 }), false);
  assert.equal(isSleepGap(now - 1000, now), false);
  assert.equal(isSleepGap(now - 21000, now), true);
});

test("needsHeartbeat fires every 5 seconds", () => {
  const now = at(2026, 12, 17, 9, 0);
  const s = createFocus({ minutes: 25, now });
  assert.equal(needsHeartbeat(s, now + 4000), false);
  assert.equal(needsHeartbeat(s, now + 5000), true);
  assert.equal(needsHeartbeat({ ...s, lastSeenAt: now + 3000 }, now + 8000), true);
});

test("heartbeat saves are throttled while lastSeenAt keeps moving every 5 seconds", () => {
  const now = at(2026, 12, 17, 9, 0);
  assert.equal(HEARTBEAT_SAVE_MS, 15000);
  assert.equal(heartbeatSaveDue(now, now + 5000), false);
  assert.equal(heartbeatSaveDue(now, now + 14000), false);
  assert.equal(heartbeatSaveDue(now, now + 15000), true);
  assert.equal(heartbeatSaveDue(0, now), true);
});

test("recoverPlan covers grow, wither, continue, break", () => {
  const now = at(2026, 12, 17, 12, 0);
  const focus = createFocus({ minutes: 25, now: now - 10 * 60000 });
  assert.deepEqual(recoverPlan(null, now, "manual"), { type: "none" });
  assert.deepEqual(recoverPlan(focus, now, "manual"), { type: "continue" });
  assert.deepEqual(recoverPlan(focus, now + 30 * 60000, "manual"), { type: "grow" });
  // leave mode: unseen for longer than the heartbeat gap counts as leaving.
  assert.deepEqual(recoverPlan({ ...focus, lastSeenAt: now }, now + 1000, "leave"), { type: "continue" });
  assert.deepEqual(recoverPlan(focus, now + 60 * 1000, "leave"), { type: "wither", cause: "left" });
  assert.deepEqual(recoverPlan({ ...focus, lastSeenAt: now }, now + 60 * 1000, "leave", 120000), { type: "continue" });
  assert.deepEqual(recoverPlan(focus, now + 60 * 1000, "manual"), { type: "continue" });
  const brk = createBreak({ now: now - 2 * 60000 });
  assert.deepEqual(recoverPlan(brk, now, "leave"), { type: "continue" });
  assert.deepEqual(recoverPlan(brk, now + 10 * 60000, "leave"), { type: "break-done" });
});

test("makeSession records grown and withered results with the day they ended on", () => {
  const start = at(2026, 12, 17, 23, 50);
  const end = at(2026, 12, 18, 0, 15);
  const focus = createFocus({ minutes: 25, todoId: "t1", todoText: "写报告", now: start });
  const grown = makeSession(focus, end, "grown");
  assert.equal(grown.kind, "focus");
  assert.equal(grown.date, "2026-12-18");
  assert.equal(grown.result, "grown");
  assert.equal(grown.minutes, 25);
  assert.equal(grown.cause, null);
  assert.equal(grown.todoId, "t1");
  assert.equal(grown.todoText, "写报告");
  assert.equal(grown.tier, "sapling");
  const withered = makeSession(focus, end, "withered", "left");
  assert.equal(withered.minutes, 0);
  assert.equal(withered.cause, "left");
});

// ---- dates ----------------------------------------------------------------------

test("dayOf uses the local calendar date and the date helpers agree", () => {
  assert.equal(dayOf(at(2026, 12, 17, 0, 0)), "2026-12-17");
  assert.equal(dayOf(at(2026, 12, 17, 23, 59, 59)), "2026-12-17");
  assert.equal(dayOf(at(2027, 1, 1, 0, 0)), "2027-01-01");
  assert.equal(isDayKey("2026-12-17"), true);
  assert.equal(isDayKey("2026-13-01"), true, "shape only: month/day are not validated here");
  assert.equal(isDayKey("2026/12/17"), false);
  assert.equal(isDayKey(null), false);
  assert.equal(weekdayIndex("2026-12-14"), 0);
  assert.equal(weekdayIndex("2026-12-17"), 3);
  assert.equal(weekdayIndex("2026-12-20"), 6);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(daysInMonth(2026, 12), 31);
  assert.equal(monthKey("2026-12-17"), "2026-12");
});

test("shiftDay crosses months, years and leap days", () => {
  assert.equal(shiftDay("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDay("2028-03-01", -1), "2028-02-29");
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftDay("2026-01-01", -1), "2025-12-31");
  assert.equal(shiftDay("2026-12-17", -6), "2026-12-11");
});

// ---- dailies --------------------------------------------------------------------

test("daily tasks reset when the calendar day changes and track streaks", () => {
  const lateThu = at(2026, 12, 17, 23, 59);
  const earlyFri = at(2026, 12, 18, 0, 0);
  const d = daily({ doneDays: ["2026-12-17"] });
  assert.equal(dayOf(lateThu), "2026-12-17");
  assert.equal(dailyDone(d, lateThu), true);
  assert.equal(dailyDone(d, earlyFri), false);
  assert.equal(dailyDone({ doneDays: [] }, lateThu), false);

  assert.deepEqual(toggleDailyDay(["2026-12-16"], at(2026, 12, 17, 8)), ["2026-12-16", "2026-12-17"]);
  assert.deepEqual(toggleDailyDay(["2026-12-16", "2026-12-17"], at(2026, 12, 17, 8)), ["2026-12-16"]);
  assert.deepEqual(toggleDailyDay(["2024-01-01"], lateThu), ["2026-12-17"]);
  assert.deepEqual(toggleDailyDay(["2026-12-17", "2026-12-17"], lateThu), []);
  assert.equal(DAILY_HISTORY_LIMIT, 400);

  const three = daily({ doneDays: ["2026-12-15", "2026-12-16", "2026-12-17"] });
  assert.equal(dailyStreak(three, lateThu), 3);
  assert.equal(dailyStreak(three, earlyFri), 3);
  assert.equal(dailyStreak(three, at(2026, 12, 19, 9)), 0);
  const afterUndo = { ...three, doneDays: toggleDailyDay(three.doneDays, lateThu) };
  assert.equal(dailyStreak(afterUndo, lateThu), 2);
  assert.equal(dailyStreak(daily({ doneDays: ["2026-12-17"] }), lateThu), 1);
  assert.equal(dailyStreak(daily(), lateThu), 0);
});

test("repeat schedules: daily interval, weekly weekdays, monthly and yearly dates", () => {
  const d3 = { startDate: "2026-12-17", repeat: rep("daily", { every: 3 }) };
  assert.equal(dailyDueOnDay(d3, "2026-12-16"), false);
  assert.equal(dailyDueOnDay(d3, "2026-12-17"), true);
  assert.equal(dailyDueOnDay(d3, "2026-12-18"), false);
  assert.equal(dailyDueOnDay(d3, "2026-12-20"), true);

  // 2026-12-17 is a Thursday; days is Monday-first: Mon=0 ... Thu=3.
  const days = [true, false, false, true, false, false, false];
  const w2 = { startDate: "2026-12-17", repeat: rep("weekly", { every: 2, days }) };
  assert.equal(dailyDueOnDay(w2, "2026-12-17"), true);
  assert.equal(dailyDueOnDay(w2, "2026-12-21"), false);
  assert.equal(dailyDueOnDay(w2, "2026-12-28"), true);
  assert.equal(dailyDueOnDay(w2, "2026-12-29"), false);
  assert.equal(dailyDueOnDay(w2, "2026-12-31"), true);
  assert.equal(dailyDueOnDay(w2, "2027-01-04"), false);
  assert.equal(dailyDueOnDay(w2, "2027-01-11"), true);
  const none = { startDate: "2026-12-17", repeat: rep("weekly", { days: [false, false, false, false, false, false, false] }) };
  assert.equal(dailyDueOnDay(none, "2026-12-17"), false);

  const m = { startDate: "2026-01-31", repeat: rep("monthly", { monthDay: 31 }) };
  assert.equal(dailyDueOnDay(m, "2026-01-30"), false);
  assert.equal(dailyDueOnDay(m, "2026-01-31"), true);
  assert.equal(dailyDueOnDay(m, "2026-02-28"), true);
  assert.equal(dailyDueOnDay(m, "2026-02-27"), false);
  assert.equal(dailyDueOnDay(m, "2026-03-31"), true);
  assert.equal(dailyDueOnDay(m, "2026-04-30"), true);
  const m2 = { startDate: "2026-01-15", repeat: rep("monthly", { every: 2, monthDay: 15 }) };
  assert.equal(dailyDueOnDay(m2, "2026-01-15"), true);
  assert.equal(dailyDueOnDay(m2, "2026-02-15"), false);
  assert.equal(dailyDueOnDay(m2, "2026-03-15"), true);
  assert.equal(dailyDueOnDay(m2, "2026-05-15"), true);

  const y = { startDate: "2026-12-17", repeat: rep("yearly") };
  assert.equal(dailyDueOnDay(y, "2026-12-17"), true);
  assert.equal(dailyDueOnDay(y, "2027-12-17"), true);
  assert.equal(dailyDueOnDay(y, "2027-12-16"), false);
  const y2 = { startDate: "2026-12-17", repeat: rep("yearly", { every: 2 }) };
  assert.equal(dailyDueOnDay(y2, "2027-12-17"), false);
  assert.equal(dailyDueOnDay(y2, "2028-12-17"), true);
  const leap = { startDate: "2028-02-29", repeat: rep("yearly") };
  assert.equal(dailyDueOnDay(leap, "2029-02-28"), true);
  assert.equal(dailyDueOnDay(leap, "2029-03-01"), false);
  // Yearly needs an anchor date.
  assert.equal(dailyDueOnDay({ repeat: rep("yearly") }, "2026-12-17"), false);

  assert.equal(dailyDue(daily(), at(2026, 12, 17, 23)), true);
  assert.equal(dailyDue(daily(), at(2026, 12, 18, 0)), true);
  assert.equal(dailyDueOnDay(daily(), "not-a-day"), false);
});

test("a paused daily is never due and has no streak", () => {
  const paused = daily({ paused: true, doneDays: ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"] });
  assert.equal(dailyDueOnDay(paused, "2026-12-17"), false);
  assert.equal(dailyDue(paused, at(2026, 12, 17, 12)), false);
  assert.equal(dailyStreak(paused, at(2026, 12, 17, 12)), 0);
  const resumed = { ...paused, paused: false };
  assert.equal(dailyDueOnDay(resumed, "2026-12-17"), true);
  assert.equal(dailyStreak(resumed, at(2026, 12, 17, 12)), 4);
});

test("streaks skip non-due days", () => {
  const monWedFri = [true, false, true, false, true, false, false];
  const wk = daily({ repeat: rep("weekly", { days: monWedFri }), doneDays: ["2026-12-14", "2026-12-16"] });
  assert.equal(dailyStreak(wk, at(2026, 12, 17, 12)), 2);
  assert.equal(dailyStreak(wk, at(2026, 12, 18, 9)), 2);
  assert.equal(dailyStreak(wk, at(2026, 12, 19, 9)), 0);
  const withFri = { ...wk, doneDays: ["2026-12-14", "2026-12-16", "2026-12-18"] };
  assert.equal(dailyStreak(withFri, at(2026, 12, 19, 9)), 3);
  // A weekly daily with no active days, and a yearly daily without a start date.
  assert.equal(dailyStreak(daily({ repeat: rep("weekly", { days: [false, false, false, false, false, false, false] }) }), at(2026, 12, 17)), 0);
  assert.equal(dailyStreak({ repeat: rep("yearly"), doneDays: ["2026-12-17"] }, at(2026, 12, 17)), 0);
});

test("streaks have no fixed look-back cap: monthly, yearly and long weekly intervals", () => {
  // 12 monthly completions with every=12 spans 11 years, far past 500 days.
  const monthlyDays = [];
  for (let y = 2014; y <= 2025; y++) monthlyDays.push(y + "-12-17");
  const monthly = daily({
    startDate: "2014-12-17",
    repeat: rep("monthly", { every: 12, monthDay: 17 }),
    doneDays: monthlyDays,
  });
  assert.equal(dailyStreak(monthly, at(2025, 12, 17, 12)), 12);
  // A missing year still breaks it.
  assert.equal(dailyStreak({ ...monthly, doneDays: monthlyDays.filter((d) => d !== "2020-12-17") }, at(2025, 12, 17, 12)), 5);

  // 26 yearly completions.
  const yearlyDays = [];
  for (let y = 2000; y <= 2025; y++) yearlyDays.push(y + "-12-17");
  const yearly = daily({ startDate: "2000-12-17", repeat: rep("yearly"), doneDays: yearlyDays });
  assert.equal(dailyStreak(yearly, at(2025, 12, 17, 12)), 26);

  // 5 completions of a weekly daily that repeats every 99 weeks.
  const start = "2026-12-17";
  const every99Days = [];
  for (let k = 0; k < 5; k++) every99Days.push(shiftDay(start, k * 99 * 7));
  const weekly = daily({
    startDate: start,
    repeat: rep("weekly", { every: 99, days: [false, false, false, true, false, false, false] }),
    doneDays: every99Days,
  });
  const [ly, lm, ld] = every99Days[4].split("-").map(Number);
  assert.equal(dailyStreak(weekly, new Date(ly, lm - 1, ld, 12).getTime()), 5);

  // A monthly every=1 streak longer than 16 months (still inside the history).
  const m16 = [];
  for (let i = 0; i < 16; i++) {
    const y = 2025 + Math.floor((8 + i) / 12);
    const m = ((8 + i) % 12) + 1;
    m16.push(y + "-" + String(m).padStart(2, "0") + "-17");
  }
  const m1 = daily({ startDate: "2025-09-17", repeat: rep("monthly", { monthDay: 17 }), doneDays: m16 });
  assert.equal(dailyStreak(m1, at(2026, 12, 17, 12)), 16);
});

test("normalizeRepeat clamps every and monthDay and defaults bad input", () => {
  assert.deepEqual(normalizeRepeat({ freq: "odd", every: 0, monthDay: 99 }), {
    freq: "daily",
    every: 1,
    days: [true, true, true, true, true, true, true],
    monthDay: 31,
  });
  assert.equal(normalizeRepeat({ every: 1000 }).every, REPEAT_EVERY_MAX);
  assert.equal(normalizeRepeat({ every: 2.6 }).every, 3);
  assert.equal(normalizeRepeat({ monthDay: -3 }).monthDay, 1);
  assert.deepEqual(normalizeRepeat({ days: [true, false] }).days, [true, true, true, true, true, true, true]);
  assert.deepEqual(normalizeRepeat({ days: [1, 0, 1, 0, 1, 0, 1] }).days, [true, false, true, false, true, false, true]);
  assert.deepEqual(normalizeRepeat(null), { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 1 });
  assert.deepEqual(REPEAT_FREQS, ["daily", "weekly", "monthly", "yearly"]);
  assert.equal(WEEKDAY_COUNT, 7);
});

test("dailyScheduleSpec describes the rule without words", () => {
  assert.deepEqual(dailyScheduleSpec(daily()), { kind: "daily", every: 1 });
  assert.deepEqual(dailyScheduleSpec(daily({ repeat: rep("daily", { every: 3 }) })), { kind: "daily", every: 3 });
  const mwf = [true, false, true, false, true, false, false];
  assert.deepEqual(dailyScheduleSpec(daily({ repeat: rep("weekly", { days: mwf }) })), { kind: "weekly", every: 1, days: [0, 2, 4] });
  assert.deepEqual(dailyScheduleSpec(daily({ repeat: rep("weekly", { every: 2, days: mwf }) })), { kind: "weekly", every: 2, days: [0, 2, 4] });
  assert.deepEqual(dailyScheduleSpec(daily({ repeat: rep("weekly") })), { kind: "daily", every: 1 });
  assert.deepEqual(dailyScheduleSpec(daily({ repeat: rep("weekly", { days: [false, false, false, false, false, false, false] }) })), { kind: "none" });
  assert.deepEqual(dailyScheduleSpec(daily({ repeat: rep("monthly", { monthDay: 15 }) })), { kind: "monthly", every: 1, monthDay: 15 });
  assert.deepEqual(dailyScheduleSpec(daily({ repeat: rep("yearly", { every: 2 }), startDate: "2028-02-29" })), {
    kind: "yearly",
    every: 2,
    month: 2,
    day: 29,
    clamps: true,
  });
  assert.deepEqual(dailyScheduleSpec({ repeat: rep("yearly") }), { kind: "none" });
});

test("dailySignature changes whenever a derived value could change", () => {
  const base = daily({ doneDays: ["2026-12-16"] });
  const sig = dailySignature(base, "2026-12-17");
  assert.equal(dailySignature({ ...base }, "2026-12-17"), sig);
  assert.notEqual(dailySignature(base, "2026-12-18"), sig);
  assert.notEqual(dailySignature({ ...base, startDate: "2026-12-15" }, "2026-12-17"), sig);
  assert.notEqual(dailySignature({ ...base, paused: true }, "2026-12-17"), sig);
  assert.notEqual(dailySignature({ ...base, repeat: rep("daily", { every: 2 }) }, "2026-12-17"), sig);
  assert.notEqual(dailySignature({ ...base, repeat: rep("weekly", { days: [false, true, true, true, true, true, true] }) }, "2026-12-17"), sig);
  assert.notEqual(dailySignature({ ...base, repeat: rep("monthly", { monthDay: 9 }) }, "2026-12-17"), sig);
  assert.notEqual(dailySignature({ ...base, doneDays: ["2026-12-15", "2026-12-16"] }, "2026-12-17"), sig);
  assert.notEqual(dailySignature({ ...base, doneDays: [] }, "2026-12-17"), sig);
});

// ---- sub-items ------------------------------------------------------------------

test("normalizeSub cleans text, keeps ids unique and caps the list", () => {
  assert.deepEqual(normalizeSub([{ id: "a", text: "  one ", done: true }, { text: "two" }]), [
    { id: "a", text: "one", done: true },
    { id: "s1", text: "two", done: false },
  ]);
  assert.deepEqual(normalizeSub([{ id: "a", text: "x" }, { id: "a", text: "y" }]), [
    { id: "a", text: "x", done: false },
    { id: "ax", text: "y", done: false },
  ]);
  assert.deepEqual(normalizeSub([{ text: "  " }, null, { text: 5 }]), []);
  assert.deepEqual(normalizeSub("nope"), []);
  assert.deepEqual(
    normalizeSub([
      { id: "a", text: "linked", hid: "  chk_123  " },
      { id: "b", text: "bad hid", hid: "bad hid" },
      { id: "c", text: "number hid", hid: 5 },
    ]),
    [
      { id: "a", text: "linked", done: false, hid: "chk_123" },
      { id: "b", text: "bad hid", done: false },
      { id: "c", text: "number hid", done: false },
    ],
  );
  const many = Array.from({ length: MAX_SUB_ITEMS + 5 }, (_, i) => ({ id: "s" + i, text: "t" + i }));
  assert.equal(normalizeSub(many).length, MAX_SUB_ITEMS);
});

test("a daily's sub-items are checked per day and reset with it", () => {
  const d = daily({ sub: [{ id: "a", text: "one" }, { id: "b", text: "two" }] });
  const thu = at(2026, 12, 17, 9);
  const fri = at(2026, 12, 18, 9);
  assert.deepEqual(dailySubDone(d, thu), []);
  const afterA = { ...d, ...toggleDailySub(d, "a", thu) };
  assert.deepEqual(dailySubDone(afterA, thu), ["a"]);
  assert.deepEqual(dailySubDone(afterA, fri), [], "a new day starts with nothing checked");
  const afterB = { ...afterA, ...toggleDailySub(afterA, "b", thu) };
  assert.deepEqual(dailySubDone(afterB, thu), ["a", "b"]);
  const undone = { ...afterB, ...toggleDailySub(afterB, "a", thu) };
  assert.deepEqual(dailySubDone(undone, thu), ["b"]);
  // Unknown ids are dropped, and an unknown id cannot be toggled in.
  assert.deepEqual(dailySubDone({ ...d, subDoneDay: "2026-12-17", subDoneIds: ["a", "zzz"] }, thu), ["a"]);
  assert.deepEqual(toggleDailySub({ ...d, subDoneDay: "2026-12-17", subDoneIds: ["zzz"] }, "zzz", thu).subDoneIds, ["zzz"]);
});

test("newId is unique per prefix, time and random value", () => {
  const now = at(2026, 12, 17, 9);
  assert.equal(newId("t", now, () => 0.5), "t_" + now.toString(36) + (0.5 * 0x100000000).toString(36).padStart(6, "0"));
  assert.notEqual(newId("t", now), newId("d", now));
  assert.notEqual(newId("t", now, () => 0.1), newId("t", now, () => 0.2));
});

// ---- statistics -----------------------------------------------------------------

test("recordGrown and recordWithered update totals and streak across days", () => {
  const data = { sessions: [], streak: { current: 0, longest: 0, lastDay: null }, totals: { trees: 0, withered: 0, minutes: 0 } };
  const session = (date, result = "grown", minutes = 25) => ({ kind: "focus", date, result, minutes });
  recordGrown(data, session("2026-12-15"));
  recordGrown(data, session("2026-12-16", "grown", 50));
  recordGrown(data, session("2026-12-16", "grown", 25));
  assert.equal(data.streak.current, 2);
  assert.equal(data.streak.longest, 2);
  assert.equal(data.totals.trees, 3);
  assert.equal(data.totals.minutes, 100);
  recordGrown(data, session("2026-12-18"));
  assert.equal(data.streak.current, 1, "a skipped day restarts the streak");
  assert.equal(data.streak.longest, 2);
  recordWithered(data, session("2026-12-18", "withered", 0));
  assert.equal(data.totals.withered, 1);
  assert.equal(data.sessions.length, 5);
});

test("displayStreak keeps yesterday's streak alive", () => {
  const streak = { current: 4, longest: 9, lastDay: "2026-12-16" };
  assert.equal(displayStreak(streak, "2026-12-16"), 4);
  assert.equal(displayStreak(streak, "2026-12-17"), 4);
  assert.equal(displayStreak(streak, "2026-12-18"), 0);
  assert.equal(displayStreak({ current: 0, longest: 0, lastDay: null }, "2026-12-17"), 0);
  assert.equal(displayStreak(null, "2026-12-17"), 0);
});

test("lastDays, sessionsOn, groupByDay and daySummary", () => {
  assert.deepEqual(lastDays("2026-12-17", 3), ["2026-12-15", "2026-12-16", "2026-12-17"]);
  const sessions = [
    { kind: "focus", date: "2026-12-17", result: "grown", minutes: 25, endedAt: 3 },
    { kind: "focus", date: "2026-12-17", result: "withered", minutes: 0, endedAt: 1 },
    { kind: "focus", date: "2026-12-16", result: "grown", minutes: 50, endedAt: 2 },
    { kind: "break", date: "2026-12-17", result: "grown", minutes: 5, endedAt: 4 },
  ];
  assert.equal(sessionsOn(sessions, "2026-12-17").length, 2);
  assert.equal(sessionsOn(sessions, "2026-12-15").length, 0);
  assert.deepEqual(daySummary(sessions, "2026-12-17"), { grown: 1, withered: 1, minutes: 25 });
  assert.deepEqual(daySummary(sessions, "2026-12-16"), { grown: 1, withered: 0, minutes: 50 });
  const grouped = groupByDay(sessions);
  assert.deepEqual(Array.from(grouped.keys()), ["2026-12-17", "2026-12-16"]);
  assert.deepEqual(grouped.get("2026-12-17").map((s) => s.endedAt), [1, 3]);
});

test("splitMinutes and foldSessions", () => {
  assert.deepEqual(splitMinutes(0), { hours: 0, minutes: 0 });
  assert.deepEqual(splitMinutes(45), { hours: 0, minutes: 45 });
  assert.deepEqual(splitMinutes(60), { hours: 1, minutes: 0 });
  assert.deepEqual(splitMinutes(125), { hours: 2, minutes: 5 });
  assert.deepEqual(splitMinutes(-5), { hours: 0, minutes: 0 });
  assert.deepEqual(splitMinutes("x"), { hours: 0, minutes: 0 });
  const sessions = [
    { kind: "focus", date: "2026-11-05", result: "grown", minutes: 25 },
    { kind: "focus", date: "2026-11-20", result: "withered", minutes: 0 },
    { kind: "focus", date: "2026-12-01", result: "grown", minutes: 50 },
    { kind: "focus", date: "2026-12-17", result: "grown", minutes: 25 },
  ];
  const { kept, folded } = foldSessions(sessions, "2026-12-01");
  assert.deepEqual(kept.map((s) => s.date), ["2026-12-01", "2026-12-17"]);
  assert.deepEqual(folded, [{ month: "2026-11", grown: 1, withered: 1, minutes: 25 }]);
  assert.deepEqual(foldSessions(sessions, "2020-01-01").folded, []);
});
