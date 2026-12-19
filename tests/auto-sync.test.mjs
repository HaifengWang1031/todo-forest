// The automatic sync planner: which local edits count, how edits are
// debounced and spaced, when the periodic check runs, how its configured
// period is sanitised, and how a pass finish resets the baseline.
import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_CHECK_MS,
  AUTO_COOLDOWN_MS,
  AUTO_DEBOUNCE_MS,
  AUTO_PERIOD_MS,
  AUTO_RETRY_DELAYS_MS,
  createAutoSync,
  syncFingerprint,
} from "../src/habitica/auto-sync.js";
import {
  PERIOD_HOURS_DEFAULT,
  cleanPeriodHours,
  periodMsForHours,
  stepPeriodHours,
} from "../src/habitica/sync-period.js";

function makeHarness(overrides = {}) {
  let clock = overrides.startAt ?? AUTO_PERIOD_MS * 3;
  const jobs = [];
  const starts = [];
  const state = overrides.state ?? {
    habitica: { lastSyncAt: 0, lastError: null, blockedUntil: 0, timezoneOffset: 0, ignored: [] },
    todos: [],
    dailies: [],
  };
  const flags = {
    ready: true,
    closed: false,
    running: false,
    disconnecting: false,
    failStart: false,
    ...(overrides.flags ?? {}),
  };
  const auto = createAutoSync({
    getState: () => state,
    getSync: () => flags,
    isReady: () => flags.ready,
    isClosed: () => flags.closed,
    start: (cx, reason) => {
      if (overrides.start) return overrides.start(cx, reason);
      if (flags.failStart) return null;
      starts.push({ cx, reason });
      return { ok: true };
    },
    after: (ms, fn) => {
      const job = { ms, fn, cancelled: false, fired: false };
      jobs.push(job);
      return {
        cancel() {
          job.cancelled = true;
        },
      };
    },
    now: () => clock,
    getPeriodMs: overrides.getPeriodMs ?? (() => AUTO_PERIOD_MS),
  });
  const checkMs = overrides.checkMs ?? AUTO_CHECK_MS;
  const active = (ms) =>
    jobs.filter((j) => !j.cancelled && !j.fired && (ms === undefined || j.ms === ms));
  const last = (ms) => {
    const list = active(ms);
    return list[list.length - 1] ?? null;
  };
  const autoActive = () => active().filter((j) => j.ms !== checkMs);
  const nextAuto = () => {
    const list = autoActive();
    return list[list.length - 1] ?? null;
  };
  const fire = (job) => {
    assert.ok(job, "expected a scheduled timer");
    assert.equal(job.cancelled, false);
    assert.equal(job.fired, false);
    job.fired = true;
    job.fn({ tag: "cx" });
  };
  const advance = (ms) => {
    clock += ms;
  };
  return { auto, state, flags, jobs, starts, active, last, autoActive, nextAuto, fire, advance, clock: () => clock };
}

test("the sync fingerprint covers only todo and daily fields that reach Habitica", () => {
  const base = {
    todos: [
      {
        id: "t1",
        text: "写周报",
        note: "",
        done: false,
        createdAt: 1,
        doneAt: null,
        sub: [
          { id: "s1", text: "收集数据", done: false },
          { id: "s2", text: "发给老板", done: true },
        ],
        habitica: { id: "remote_1", snapshot: { text: "写周报", note: "", done: false, subs: [] }, syncedAt: 1 },
      },
    ],
    dailies: [
      {
        id: "d1",
        text: "阅读文献",
        note: "30 分钟",
        createdAt: 1,
        startDate: "2026-12-18",
        paused: false,
        repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 18 },
        doneDays: ["2026-12-17"],
        sub: [{ id: "s1", text: "章节", done: false }],
        subDoneDay: null,
        subDoneIds: [],
      },
    ],
    sessions: [{ id: "f1" }],
    settings: { lang: "zh" },
  };
  const clone = () => JSON.parse(JSON.stringify(base));
  const fp = syncFingerprint(base);

  // Links, snapshots, local-only fields, sessions and settings are ignored.
  const bookkeeping = clone();
  bookkeeping.todos[0].habitica.snapshot.text = "changed elsewhere";
  bookkeeping.todos[0].habitica.syncedAt = 999;
  bookkeeping.todos[0].habiticaDetached = true;
  bookkeeping.todos[0].createdAt = 55;
  bookkeeping.todos[0].doneAt = 66;
  bookkeeping.todos[0].sub.reverse();
  bookkeeping.dailies[0].paused = true;
  bookkeeping.dailies[0].sub[0].done = true;
  bookkeeping.dailies[0].sub.push({ id: "s2", text: "x", done: false });
  bookkeeping.dailies[0].subDoneDay = "2026-12-18";
  bookkeeping.dailies[0].subDoneIds = ["s1"];
  bookkeeping.sessions.push({ id: "f2" });
  bookkeeping.settings = { lang: "en" };
  assert.equal(syncFingerprint(bookkeeping), fp);

  // Reordering tasks or checklist items is local-only too.
  const two = clone();
  two.todos.unshift({ id: "t0", text: "另一条", note: "", done: false, sub: [] });
  two.dailies.push({ ...two.dailies[0], id: "d0" });
  const swapped = JSON.parse(JSON.stringify(two));
  swapped.todos.reverse();
  swapped.dailies.reverse();
  swapped.todos.find((t) => t.id === "t1").sub.reverse();
  assert.equal(syncFingerprint(swapped), syncFingerprint(two));

  const changes = [
    (s) => { s.todos[0].done = true; },
    (s) => { s.todos[0].text = "改名"; },
    (s) => { s.todos[0].note = "备注"; },
    (s) => { s.todos[0].sub[0].done = true; },
    (s) => { s.todos[0].sub[0].text = "改名"; },
    (s) => { s.todos[0].sub.push({ id: "s3", text: "新子项", done: false }); },
    (s) => { s.todos[0].sub = s.todos[0].sub.filter((x) => x.id !== "s1"); },
    (s) => { s.todos.push({ id: "t2", text: "新待办", note: "", done: false, sub: [] }); },
    (s) => { s.todos = []; },
    (s) => { s.dailies[0].text = "改名"; },
    (s) => { s.dailies[0].note = "备注"; },
    (s) => { s.dailies[0].startDate = "2026-12-19"; },
    (s) => { s.dailies[0].repeat.every = 2; },
    (s) => { s.dailies[0].repeat.freq = "weekly"; },
    (s) => { s.dailies[0].repeat.days[0] = false; },
    (s) => { s.dailies[0].repeat.monthDay = 19; },
    (s) => { s.dailies[0].doneDays.push("2026-12-18"); },
    (s) => {
      s.dailies.push({
        id: "d2",
        text: "新每日",
        note: "",
        startDate: "2026-12-18",
        repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 18 },
        doneDays: [],
      });
    },
    (s) => { s.dailies = []; },
  ];
  for (const change of changes) {
    const next = clone();
    change(next);
    assert.notEqual(syncFingerprint(next), fp, change.toString());
  }
});

test("local edits coalesce into one debounced pass and automatic passes stay 30 s apart", () => {
  const h = makeHarness();
  h.auto.start({});
  assert.equal(h.starts.length, 0);
  assert.equal(h.active(AUTO_CHECK_MS).length, 1);
  assert.equal(h.autoActive().length, 0);

  h.state.todos.push({ id: "t1", text: "写周报", note: "", done: false, sub: [] });
  assert.equal(h.auto.noteLocalChange(h.state), true);
  const first = h.nextAuto();
  assert.ok(first);
  h.state.todos[0].done = true;
  assert.equal(h.auto.noteLocalChange(h.state), true);
  assert.equal(h.autoActive().length, 1, "a burst shares one queued pass");
  assert.equal(h.nextAuto(), first);

  h.fire(first);
  assert.deepEqual(h.starts.map((s) => s.reason), ["auto"]);
  assert.equal(h.autoActive().length, 0);

  // A change right after that pass waits out the cooldown.
  h.advance(5000);
  h.state.todos[0].text = "改名";
  assert.equal(h.auto.noteLocalChange(h.state), true);
  const second = h.nextAuto();
  assert.ok(second);
  assert.equal(second.ms, AUTO_COOLDOWN_MS - 5000);
  // Firing early re-arms the wait instead of starting inside the cooldown.
  h.fire(second);
  assert.equal(h.starts.length, 1);
  const retry = h.nextAuto();
  assert.ok(retry);
  assert.equal(retry.ms, AUTO_COOLDOWN_MS - 5000);
  h.advance(AUTO_COOLDOWN_MS - 5000);
  h.fire(retry);
  assert.equal(h.starts.length, 2);
  assert.equal(h.starts[1].reason, "auto");
});

test("the planner waits for readiness and stops on disconnect or a closed panel", () => {
  const h = makeHarness({ flags: { ready: false } });
  h.auto.start({});
  h.state.todos.push({ id: "t1", text: "写周报", note: "", done: false, sub: [] });
  assert.equal(h.auto.noteLocalChange(h.state), false);
  assert.equal(h.autoActive().length, 0);

  h.flags.ready = true;
  assert.equal(h.auto.resume(), true, "becoming ready queues the edit made while not ready");
  assert.equal(h.autoActive().length, 1);
  h.state.todos[0].done = true;
  assert.equal(h.auto.noteLocalChange(h.state), true);
  assert.equal(h.autoActive().length, 1);

  h.flags.disconnecting = true;
  h.fire(h.nextAuto());
  assert.equal(h.starts.length, 0, "a disconnect drops the queued pass");
  h.flags.disconnecting = false;

  h.state.todos[0].text = "再次改名";
  assert.equal(h.auto.noteLocalChange(h.state), true);
  h.flags.closed = true;
  h.fire(h.nextAuto());
  assert.equal(h.starts.length, 0, "a closed panel starts nothing");
  h.flags.closed = false;

  h.state.todos[0].note = "备注";
  assert.equal(h.auto.noteLocalChange(h.state), true);
  const pendingJob = h.nextAuto();
  const checkJob = h.last(AUTO_CHECK_MS);
  h.auto.close();
  assert.equal(pendingJob.cancelled, true);
  assert.equal(checkJob.cancelled, true);
  h.state.todos[0].done = false;
  assert.equal(h.auto.noteLocalChange(h.state), false);
  assert.equal(h.active().length, 0);
});

test("a refused start backs off by the cooldown and keeps the change pending", () => {
  const h = makeHarness();
  h.auto.start({});
  h.flags.failStart = true;
  h.state.todos.push({ id: "t1", text: "写周报", note: "", done: false, sub: [] });
  assert.equal(h.auto.noteLocalChange(h.state), true);
  h.fire(h.nextAuto());
  assert.equal(h.starts.length, 0);
  const first = h.nextAuto();
  assert.ok(first, "the refused change stays queued");
  assert.equal(first.ms, AUTO_COOLDOWN_MS, "a refused start waits out the cooldown instead of every debounce");
  assert.equal(h.active(AUTO_DEBOUNCE_MS).length, 0);
  // Still refused after the cooldown: back off again without dropping it.
  h.advance(AUTO_COOLDOWN_MS);
  h.fire(first);
  assert.equal(h.starts.length, 0);
  const second = h.nextAuto();
  assert.ok(second);
  assert.equal(second.ms, AUTO_COOLDOWN_MS);
  // Once spawn works again the retry goes through.
  h.flags.failStart = false;
  h.advance(AUTO_COOLDOWN_MS);
  h.fire(second);
  assert.equal(h.starts.length, 1);
  assert.equal(h.starts[0].reason, "auto");
  // A later pass finishing finds no pending change left to schedule.
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: true, done: true, blocked: false, cancelled: false, error: null });
  assert.equal(h.autoActive().length, 0);
});

test("a spawn failure reported as a null summary backs off instead of spinning", () => {
  let h;
  h = makeHarness({
    start: () => {
      h.auto.onPassFinished(null);
      return null;
    },
  });
  h.auto.start({});
  h.state.todos.push({ id: "t1", text: "写周报", note: "", done: false, sub: [] });
  assert.equal(h.auto.noteLocalChange(h.state), true);
  h.fire(h.nextAuto());
  assert.equal(h.autoActive().length, 1, "one retry is queued");
  const retry = h.nextAuto();
  assert.equal(retry.ms, AUTO_COOLDOWN_MS);
  assert.equal(h.active(AUTO_DEBOUNCE_MS).length, 0, "the debounce interval is not reused as a retry loop");
});

test("a pending change survives a not-ready window and resume() re-arms it", () => {
  const h = makeHarness();
  h.auto.start({});
  h.state.todos.push({ id: "t1", text: "写周报", note: "", done: false, sub: [] });
  assert.equal(h.auto.noteLocalChange(h.state), true);
  h.flags.ready = false;
  h.fire(h.nextAuto());
  assert.equal(h.starts.length, 0);
  assert.equal(h.autoActive().length, 0);
  h.flags.ready = true;
  assert.equal(h.auto.resume(), true);
  const retry = h.nextAuto();
  assert.ok(retry);
  h.fire(retry);
  assert.equal(h.starts.length, 1);
  assert.equal(h.starts[0].reason, "auto");
  // With nothing new, resume is a no-op and does not queue a pass.
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: true, done: true, blocked: false, cancelled: false, error: null });
  assert.equal(h.auto.resume(), false);
  assert.equal(h.autoActive().length, 0);
});

test("edits during a pass are queued after it, and own writes do not loop", () => {
  const h = makeHarness();
  h.auto.start({});
  h.state.todos.push({ id: "t1", text: "写周报", note: "", done: false, sub: [] });
  assert.equal(h.auto.noteLocalChange(h.state), true);
  // A manual pass starts and consumes the queued change.
  h.auto.onPassStarted();
  assert.equal(h.autoActive().length, 0);

  // A new edit arrives while that pass is running.
  h.flags.running = true;
  h.state.todos.push({ id: "t2", text: "读书", note: "", done: false, sub: [] });
  assert.equal(h.auto.noteLocalChange(h.state), true);
  h.fire(h.nextAuto());
  assert.equal(h.starts.length, 0, "nothing starts while a pass is running");
  h.flags.running = false;

  h.auto.onPassFinished({ ok: true, done: true, blocked: false, cancelled: false, error: null });
  const queued = h.nextAuto();
  assert.ok(queued);
  h.fire(queued);
  assert.equal(h.starts.length, 1);
  assert.equal(h.starts[0].reason, "auto");

  // The pass's own writes do not count as local edits.
  h.auto.onPassStarted();
  h.state.todos[0].habitica = { id: "remote_1", snapshot: { text: "写周报" }, syncedAt: 5 };
  h.auto.onPassFinished({ ok: true, done: true, blocked: false, cancelled: false, error: null });
  assert.equal(h.auto.noteLocalChange(h.state), false);
  assert.equal(h.autoActive().length, 0);

  // A partial pass continues after the cooldown; non-retryable errors,
  // blocks and cancellations do not.
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: true, done: false, blocked: false, cancelled: false, error: null });
  const follow = h.nextAuto();
  assert.ok(follow);
  assert.equal(follow.ms, AUTO_COOLDOWN_MS);
  h.advance(AUTO_COOLDOWN_MS);
  h.fire(follow);
  assert.equal(h.starts.length, 2);

  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "auth" } });
  assert.equal(h.autoActive().length, 0);
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: true, done: false, blocked: true, cancelled: false, error: null });
  assert.equal(h.autoActive().length, 0);
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: true, done: false, blocked: false, cancelled: true, error: null });
  assert.equal(h.autoActive().length, 0);
});

test("transient read failures retry with bounded backoff, then wait for a new trigger", () => {
  const h = makeHarness();
  h.auto.start({});
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "network" }, mutated: false });
  let job = h.nextAuto();
  assert.ok(job);
  assert.equal(job.ms, AUTO_RETRY_DELAYS_MS[0]);

  // Each automatic retry moves to the next delay: timeout, server, then stop.
  h.advance(AUTO_RETRY_DELAYS_MS[0]);
  h.fire(job);
  assert.equal(h.starts.at(-1).reason, "retry");
  h.auto.onPassStarted("retry");
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "timeout" }, mutated: false });
  job = h.nextAuto();
  assert.ok(job);
  assert.equal(job.ms, AUTO_RETRY_DELAYS_MS[1]);

  h.advance(AUTO_RETRY_DELAYS_MS[1]);
  h.fire(job);
  h.auto.onPassStarted("retry");
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "server" }, mutated: false });
  job = h.nextAuto();
  assert.ok(job);
  assert.equal(job.ms, AUTO_RETRY_DELAYS_MS[2]);

  h.advance(AUTO_RETRY_DELAYS_MS[2]);
  h.fire(job);
  h.auto.onPassStarted("retry");
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "network" }, mutated: false });
  assert.equal(h.autoActive().length, 0, "the third retry is the last automatic attempt");

  // A fresh pass after the budget is spent starts a new retry streak.
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "network" }, mutated: false });
  assert.equal(h.nextAuto().ms, AUTO_RETRY_DELAYS_MS[0]);
});

test("success resets the retry streak and unsafe or non-transient failures stay manual", () => {
  const h = makeHarness();
  h.auto.start({});
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "network" }, mutated: false });
  let job = h.nextAuto();
  assert.ok(job);
  h.advance(AUTO_RETRY_DELAYS_MS[0]);
  h.fire(job);
  h.auto.onPassStarted("retry");
  h.auto.onPassFinished({ ok: true, done: true, blocked: false, cancelled: false, error: null, mutated: false });
  assert.equal(h.autoActive().length, 0);

  // The next failure starts at the first delay again because success reset it.
  h.auto.onPassStarted("retry");
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "network" }, mutated: false });
  job = h.nextAuto();
  assert.ok(job);
  assert.equal(job.ms, AUTO_RETRY_DELAYS_MS[0]);

  const skipped = [
    { ok: false, done: false, blocked: false, cancelled: false, error: { kind: "network" }, mutated: true },
    { ok: false, done: false, blocked: false, cancelled: false, error: { kind: "auth" } },
    { ok: false, done: false, blocked: false, cancelled: false, error: { kind: "rate-limit" } },
    { ok: false, done: false, blocked: false, cancelled: false, error: { kind: "validation" } },
    { ok: true, done: false, blocked: true, cancelled: false, error: null },
    { ok: false, done: false, blocked: false, cancelled: true, error: { kind: "network" } },
  ];
  for (const summary of skipped) {
    h.auto.onPassStarted();
    h.auto.onPassFinished(summary);
    assert.equal(h.autoActive().length, 0, "no retry for " + JSON.stringify(summary));
  }
});

test("resume clears a queued retry, local edits supersede it, and a refused retry backs off", () => {
  const h = makeHarness();
  h.auto.start({});
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "network" }, mutated: false });
  const queued = h.nextAuto();
  assert.ok(queued);
  assert.equal(queued.ms, AUTO_RETRY_DELAYS_MS[0]);
  assert.equal(h.auto.resume(), false);
  assert.equal(queued.cancelled, true, "reconnecting cancels the queued retry");
  assert.equal(h.autoActive().length, 0);

  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "network" }, mutated: false });
  const retry = h.nextAuto();
  assert.ok(retry);
  h.state.todos.push({ id: "t1", text: "写周报", note: "", done: false, sub: [] });
  assert.equal(h.auto.noteLocalChange(h.state), true);
  assert.equal(retry.cancelled, true, "a local edit replaces the slower retry");
  const local = h.nextAuto();
  assert.ok(local);
  assert.equal(local.ms, AUTO_DEBOUNCE_MS);

  // If the host refuses the retry start, the next backoff is queued.
  h.auto.onPassStarted();
  h.auto.onPassFinished({ ok: false, done: false, blocked: false, cancelled: false, error: { kind: "network" }, mutated: false });
  const refused = h.nextAuto();
  assert.ok(refused);
  assert.equal(refused.ms, AUTO_RETRY_DELAYS_MS[0]);
  h.flags.failStart = true;
  h.advance(AUTO_RETRY_DELAYS_MS[0]);
  h.fire(refused);
  const next = h.nextAuto();
  assert.ok(next);
  assert.equal(next.ms, AUTO_RETRY_DELAYS_MS[1]);
});

test("a blocked window defers the queued pass until it ends", () => {
  const h = makeHarness();
  h.auto.start({});
  h.state.habitica.blockedUntil = h.clock() + 60000;
  h.state.todos.push({ id: "t1", text: "写周报", note: "", done: false, sub: [] });
  assert.equal(h.auto.noteLocalChange(h.state), true);
  h.fire(h.nextAuto());
  assert.equal(h.starts.length, 0);
  const later = h.nextAuto();
  assert.ok(later);
  assert.equal(later.ms, 61000);
  h.advance(61000);
  h.fire(later);
  assert.equal(h.starts.length, 1);
  assert.equal(h.starts[0].reason, "auto");
});

test("the 24-hour check triggers for a stale lastSyncAt and retries once a day", () => {
  const h = makeHarness();
  h.auto.start({});
  assert.equal(h.auto.periodicCheck({ tag: "cx" }), false, "never synced: wait for Connect or Sync now");

  h.state.habitica.lastSyncAt = h.clock() - (AUTO_PERIOD_MS - 60000);
  assert.equal(h.auto.periodicCheck({ tag: "cx" }), false, "not a day old yet");
  assert.equal(h.autoActive().length, 0);

  h.state.habitica.lastSyncAt = h.clock() - AUTO_PERIOD_MS - 1;
  assert.equal(h.auto.periodicCheck({ tag: "cx" }), true);
  const job = h.nextAuto();
  assert.ok(job);
  h.fire(job);
  assert.equal(h.starts.length, 1);
  assert.equal(h.starts[0].reason, "periodic");

  // A failed or recent periodic attempt is not retried hourly.
  assert.equal(h.auto.periodicCheck({ tag: "cx" }), false);
  assert.equal(h.autoActive().length, 0);
  h.advance(AUTO_PERIOD_MS);
  assert.equal(h.auto.periodicCheck({ tag: "cx" }), true);
  const second = h.nextAuto();
  assert.ok(second);
  h.fire(second);
  assert.equal(h.starts.length, 2);

  // The hourly chain re-arms itself and catches a stale account up.
  h.state.habitica.lastSyncAt = h.clock() - AUTO_PERIOD_MS - 1;
  h.advance(AUTO_PERIOD_MS);
  const check = h.last(AUTO_CHECK_MS);
  assert.ok(check);
  h.fire(check);
  assert.ok(h.last(AUTO_CHECK_MS), "a fresh hourly check is armed");
  const due = h.nextAuto();
  assert.ok(due);
  h.fire(due);
  assert.equal(h.starts.at(-1).reason, "periodic");

  // Blocked accounts and running passes skip the check.
  assert.equal(h.auto.periodicCheck({ tag: "cx" }), false);
  h.advance(AUTO_PERIOD_MS);
  h.state.habitica.blockedUntil = h.clock() + 5000;
  assert.equal(h.auto.periodicCheck({ tag: "cx" }), false);
  h.state.habitica.blockedUntil = 0;
  h.flags.running = true;
  assert.equal(h.auto.periodicCheck({ tag: "cx" }), false);
});

test("a refused periodic start waits a full period before checking again", () => {
  const h = makeHarness();
  h.auto.start({});
  h.state.habitica.lastSyncAt = h.clock() - AUTO_PERIOD_MS - 1;
  h.flags.failStart = true;
  assert.equal(h.auto.periodicCheck({}), true);
  const job = h.nextAuto();
  assert.ok(job);
  h.fire(job);
  assert.equal(h.starts.length, 0, "the refused periodic start did not run");
  // The refusal counts as a periodic attempt: the hourly check does not queue
  // another pass right away.
  assert.equal(h.auto.periodicCheck({}), false);
  assert.equal(h.autoActive().length, 0);
  h.advance(AUTO_PERIOD_MS - 1);
  assert.equal(h.auto.periodicCheck({}), false, "still inside the failed attempt period");
  h.flags.failStart = false;
  h.advance(1);
  assert.equal(h.auto.periodicCheck({}), true, "a full period later the check is due again");
  h.fire(h.nextAuto());
  assert.equal(h.starts.length, 1);
  assert.equal(h.starts[0].reason, "periodic");
});

test("cleanPeriodHours and stepPeriodHours keep the period within bounds and presets", () => {
  assert.equal(PERIOD_HOURS_DEFAULT, 24);
  assert.equal(periodMsForHours(24), AUTO_PERIOD_MS);
  assert.equal(cleanPeriodHours(undefined), 24);
  assert.equal(cleanPeriodHours("x"), 24);
  assert.equal(cleanPeriodHours(null), 24);
  assert.equal(cleanPeriodHours(""), 24);
  assert.equal(cleanPeriodHours("   "), 24);
  assert.equal(cleanPeriodHours(false), 24);
  assert.equal(cleanPeriodHours(true), 24);
  assert.equal(cleanPeriodHours([]), 24);
  assert.equal(cleanPeriodHours({}), 24);
  assert.equal(cleanPeriodHours(0), 1);
  assert.equal(cleanPeriodHours(999), 168);
  assert.equal(cleanPeriodHours(12.6), 13);
  assert.equal(stepPeriodHours(24, 1), 48);
  assert.equal(stepPeriodHours(24, -1), 12);
  assert.equal(stepPeriodHours(1, -1), 1);
  assert.equal(stepPeriodHours(168, 1), 168);
  assert.equal(stepPeriodHours(10, 1), 12);
  assert.equal(stepPeriodHours(10, -1), 6);
});

test("a configured period drives due checks, retry spacing and the adaptive check cadence", () => {
  const sixHours = 6 * 60 * 60 * 1000;
  let period = sixHours;
  const h = makeHarness({ getPeriodMs: () => period });
  h.auto.start({});
  assert.equal(h.active(AUTO_CHECK_MS).length, 1, "long periods still poll hourly");

  h.state.habitica.lastSyncAt = h.clock() - period + 60000;
  assert.equal(h.auto.periodicCheck({}), false, "not due before the configured period");
  h.state.habitica.lastSyncAt = h.clock() - period - 1;
  assert.equal(h.auto.periodicCheck({}), true);
  h.fire(h.nextAuto());
  assert.equal(h.starts.at(-1).reason, "periodic");

  // The retry cap follows the configured period instead of the default day.
  h.advance(period - 60000);
  assert.equal(h.auto.periodicCheck({}), false);
  h.advance(60000);
  assert.equal(h.auto.periodicCheck({}), true);
  h.fire(h.nextAuto());
  assert.equal(h.starts.length, 2);

  // A one-hour period polls every 15 minutes so a due pass is not held back an hour.
  period = 60 * 60 * 1000;
  const fast = makeHarness({ getPeriodMs: () => period, checkMs: 15 * 60 * 1000 });
  fast.auto.start({});
  assert.equal(fast.active(15 * 60 * 1000).length, 1);
  assert.equal(fast.active(AUTO_CHECK_MS).length, 0);
});

test("refresh reschedules the check and re-evaluates due when the period changes", () => {
  let period = AUTO_PERIOD_MS;
  const h = makeHarness({ getPeriodMs: () => period, checkMs: 15 * 60 * 1000 });
  h.state.habitica.lastSyncAt = h.clock() - 2 * 60 * 60 * 1000;
  h.auto.start({});
  assert.equal(h.active(AUTO_DEBOUNCE_MS).length, 0, "two hours is fresh under the default 24-hour period");
  assert.equal(h.active(AUTO_CHECK_MS).length, 1);

  period = 60 * 60 * 1000;
  assert.equal(h.auto.refresh(), true, "shortening the period makes the account due now");
  assert.equal(h.active(15 * 60 * 1000).length, 1, "the check timer adopts the shorter cadence");
  const job = h.nextAuto();
  assert.ok(job);
  h.fire(job);
  assert.equal(h.starts.at(-1).reason, "periodic");

  // Lengthening the period drops a queued periodic pass that is no longer due.
  let longPeriod = 60 * 60 * 1000;
  const second = makeHarness({ getPeriodMs: () => longPeriod, checkMs: 15 * 60 * 1000 });
  second.state.habitica.lastSyncAt = second.clock() - 2 * 60 * 60 * 1000;
  second.auto.start({});
  const queued = second.nextAuto();
  assert.ok(queued);
  longPeriod = AUTO_PERIOD_MS;
  assert.equal(second.auto.refresh(), false);
  assert.equal(queued.cancelled, true);
  assert.equal(second.active(AUTO_DEBOUNCE_MS).length, 0);
  assert.equal(second.active(AUTO_CHECK_MS).length, 1, "the check timer returns to hourly");

  // A pending local change that shared a queued periodic timer is rescheduled
  // as an automatic pass when refresh() cancels that timer.
  let shortPeriod = 60 * 60 * 1000;
  const third = makeHarness({ getPeriodMs: () => shortPeriod, checkMs: 15 * 60 * 1000 });
  third.state.habitica.lastSyncAt = third.clock() - 2 * 60 * 60 * 1000;
  third.auto.start({});
  const periodic = third.nextAuto();
  assert.ok(periodic, "the stale account queued a periodic pass");
  third.state.todos.push({ id: "t1", text: "写周报", note: "", done: false, sub: [] });
  assert.equal(third.auto.noteLocalChange(third.state), true);
  assert.equal(third.autoActive().length, 1, "the local change shared the queued timer");
  shortPeriod = AUTO_PERIOD_MS;
  assert.equal(third.auto.refresh(), false, "the longer period is no longer due");
  assert.equal(periodic.cancelled, true);
  const autoJob = third.nextAuto();
  assert.ok(autoJob, "the pending local change still has a timer");
  assert.equal(autoJob.ms, AUTO_DEBOUNCE_MS);
  third.fire(autoJob);
  assert.equal(third.starts.at(-1).reason, "auto");
});
