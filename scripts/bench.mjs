// A benchmark for the paths that run while the panel is open: one repaint,
// the derived rows behind it, and a save. Run it with `npm run bench`; add
// --json for a machine-readable report, and --samples=N to change how many
// samples each row takes (three by default). Each row reports the median and
// the min–max range of its samples, so documentation can quote measured ranges
// instead of single-run numbers.
//
//   node scripts/bench.mjs [--json] [--samples=3]
import * as fs from "node:fs/promises";
import { bootPanel, dayKey } from "../tests/helpers.mjs";
import { bigState } from "../tests/fixtures.mjs";
import { groupByDay } from "../src/focus/stats.js";
import {
  dailyDoneOnDay,
  dailyDueOnDay,
  dailyScheduleSpec,
  dailyStreakOnDay,
  dailySubDoneOnDay,
} from "../src/focus/recurrence.js";

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const samplesArg = args.find((a) => a.startsWith("--samples="));
const SAMPLES = Math.max(1, Math.min(7, Number(samplesArg ? samplesArg.split("=")[1] : 3) || 3));

const ms = (fn, runs = 1) => {
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < runs; i++) fn(i);
  return Number(process.hrtime.bigint() - t0) / 1e6 / runs;
};

const round3 = (n) => Number(n.toFixed(3));

const stats = (values) => {
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const min = round3(sorted[0]);
  const max = round3(sorted[sorted.length - 1]);
  return { ms: round3(median), min, max };
};

const once = (value) => {
  const n = round3(value);
  return { ms: n, min: n, max: n };
};

const sample = (fn, runs, times = SAMPLES) => {
  const values = [];
  for (let i = 0; i < times; i++) values.push(ms(fn, runs));
  return stats(values);
};

const state = bigState();
const { panel, cx, file, cleanup } = await bootPanel("bench", { state });
const today = dayKey();

const rows = [];
const record = (name, stat, note = "") => rows.push({ name, ...stat, note });

record("repaint, idle (first)", once(ms(() => panel.render(cx))), "first paint, includes JIT warm-up");
record("repaint, idle", sample(() => panel.render(cx), 40), "median of " + SAMPLES + " samples x 40 runs");
record(
  "repaint, settings open",
  sample(() => {
    panel.ui.settings.showSettings = true;
    panel.render(cx);
    panel.ui.settings.showSettings = false;
  }, 20),
  "median of " + SAMPLES + " samples x 20 runs",
);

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
record("repaint, focusing", sample(() => panel.render(cx), 40), "median of " + SAMPLES + " samples x 40 runs");
panel.state.active = null;

record("daily rows, cached", sample(() => panel.dailyRows(today), 200), state.dailies.length + " dailies");
record(
  "daily rows, recomputed",
  sample(() => {
    for (const d of panel.state.dailies) uncachedRow(d, today);
  }, 200),
  state.dailies.length + " dailies",
);
record("session index, cached", sample(() => panel.sessionIndex.get(panel.state.sessions), 200), state.sessions.length + " sessions");
record("session index, rebuilt", sample(() => groupByDay(panel.state.sessions), 200), state.sessions.length + " sessions");
record("tick, idle", sample(() => panel.tick(cx), 200), "median of " + SAMPLES + " samples x 200 runs");

await panel.store.whenSaved();
const size = (await fs.stat(file)).size;
const saveTimes = [];
for (let i = 0; i < SAMPLES; i++) {
  panel.state.todos[0].text = "改过的待办 " + i;
  const t0 = process.hrtime.bigint();
  await panel.store.save();
  saveTimes.push(Number(process.hrtime.bigint() - t0) / 1e6);
}
record("save", stats(saveTimes), "state.json " + Math.round(size / 1024) + " KB");

await cleanup();

function uncachedRow(d, day) {
  return {
    daily: d,
    due: dailyDueOnDay(d, day),
    done: dailyDoneOnDay(d, day),
    streak: dailyStreakOnDay(d, day),
    paused: d.paused === true,
    spec: dailyScheduleSpec(d),
    subDone: dailySubDoneOnDay(d, day),
  };
}

if (asJson) {
  console.log(
    JSON.stringify(
      {
        state: { todos: state.todos.length, dailies: state.dailies.length, sessions: state.sessions.length },
        samples: SAMPLES,
        rows,
      },
      null,
      2,
    ),
  );
} else {
  const width = Math.max(...rows.map((r) => r.name.length));
  console.log("state: " + state.todos.length + " todos, " + state.dailies.length + " dailies, " + state.sessions.length + " sessions, " + SAMPLES + " samples\n");
  for (const r of rows) {
    const range = r.min === r.max ? "" : "  [" + r.min.toFixed(3) + "–" + r.max.toFixed(3) + "]";
    console.log(r.name.padEnd(width) + "  " + String(r.ms).padStart(8) + " ms" + range + (r.note ? "   " + r.note : ""));
  }
}
