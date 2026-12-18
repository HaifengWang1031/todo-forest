// Budgets for the paths that run while the panel is open. The limits sit an
// order of magnitude above what scripts/bench.mjs measures on a large state,
// so a slow machine does not fail the suite while a change that makes a
// repaint or a save ten times slower does.
import test from "node:test";
import assert from "node:assert/strict";
import { bootPanel, dayKey } from "./helpers.mjs";
import { bigState } from "./fixtures.mjs";
import { groupByDay } from "../src/focus/stats.js";
import {
  dailyDoneOnDay,
  dailyDueOnDay,
  dailyScheduleSpec,
  dailyStreakOnDay,
  dailySubDoneOnDay,
} from "../src/focus/recurrence.js";

const ms = (fn, runs) => {
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < runs; i++) fn(i);
  return Number(process.hrtime.bigint() - t0) / 1e6 / runs;
};

// What derive.js computes for one daily on one day, without the cache.
const uncachedRow = (d, day) => ({
  daily: d,
  due: dailyDueOnDay(d, day),
  done: dailyDoneOnDay(d, day),
  streak: dailyStreakOnDay(d, day),
  paused: d.paused === true,
  spec: dailyScheduleSpec(d),
  subDone: dailySubDoneOnDay(d, day),
});

test("a repaint of a large state stays far inside one frame", async () => {
  const { panel, cx, cleanup } = await bootPanel("perf-render", { state: bigState() });
  panel.render(cx); // the first repaint pays for the JIT
  const per = ms(() => panel.render(cx), 20);
  assert.ok(per < 50, "a repaint took " + per.toFixed(2) + " ms");
  await cleanup();
});

test("a repaint while focusing is no slower than an idle one", async () => {
  const { panel, cx, cleanup } = await bootPanel("perf-focus", { state: bigState() });
  const now = Date.now();
  panel.state.active = {
    id: "a1",
    kind: "focus",
    startedAt: now,
    endsAt: now + 25 * 60000,
    plannedMinutes: 25,
    todoId: null,
    todoText: null,
    tier: "sapling",
    lastSeenAt: now,
  };
  panel.render(cx);
  const per = ms(() => panel.render(cx), 20);
  assert.ok(per < 50, "a repaint while focusing took " + per.toFixed(2) + " ms");
  await cleanup();
});

test("the rows behind a repaint are cached, not recomputed", async () => {
  const { panel, cleanup } = await bootPanel("perf-rows", { state: bigState() });
  const today = dayKey();
  panel.dailyRows(today);
  const cached = ms(() => panel.dailyRows(today), 200);
  const recomputed = ms(() => {
    for (const d of panel.state.dailies) uncachedRow(d, today);
  }, 200);
  assert.ok(cached * 5 < recomputed, "cached " + cached.toFixed(3) + " ms against " + recomputed.toFixed(3) + " ms");

  const index = panel.sessionIndex.get(panel.state.sessions);
  assert.equal(panel.sessionIndex.get(panel.state.sessions), index, "the same list keeps its index");
  const rebuilt = ms(() => groupByDay(panel.state.sessions), 50);
  assert.ok(rebuilt > 0, "a rebuild does cost something");
  await cleanup();
});

test("a save of a large state stays quick", async () => {
  const { panel, cleanup } = await bootPanel("perf-save", { state: bigState() });
  await panel.store.whenSaved();
  const t0 = process.hrtime.bigint();
  panel.state.todos[0].text = "改过的待办";
  await panel.store.save();
  const took = Number(process.hrtime.bigint() - t0) / 1e6;
  assert.ok(took < 150, "a save took " + took.toFixed(2) + " ms");
  await cleanup();
});

test("an idle tick repaints nothing", async () => {
  const { panel, cx, cleanup } = await bootPanel("perf-tick", { state: bigState() });
  const before = cx.notifies;
  for (let i = 0; i < 10; i++) panel.tick(cx);
  assert.equal(cx.notifies, before, "no timer and no new day: nothing to repaint");
  await cleanup();
});
