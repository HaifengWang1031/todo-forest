// Panel wiring for automatic sync: local todo/daily edits queue a debounced
// pass, completing or deleting a linked task runs another, a stale lastSyncAt
// catches up on its own, and close cancels everything queued.
import test from "node:test";
import assert from "node:assert/strict";
import { bootPanel, click, findById, flush, textOf, waitFor } from "./helpers.mjs";
import { makeServer, fetchFor } from "./fake-habitica.mjs";
import {
  AUTO_CHECK_MS,
  AUTO_COOLDOWN_MS,
  AUTO_DEBOUNCE_MS,
  AUTO_PERIOD_MS,
  AUTO_RETRY_DELAYS_MS,
} from "../src/habitica/auto-sync.js";
import { UNDO_TTL_MS } from "../src/core/undo.js";

const USER = "user_12345678";
const TOKEN = "secret_token_abc";

const recentState = (extra = {}) => ({
  todos: [],
  dailies: [],
  habitica: {
    lastSyncAt: Date.now(),
    lastError: null,
    blockedUntil: 0,
    timezoneOffset: -480,
    ignored: [],
  },
  ...extra,
});

const activeTimers = (cx, ms) =>
  cx.timers.filter(
    (t) => t.kind === "after" && !t.cancelled && !t.fired && (ms === undefined || t.ms === ms),
  );

const fireTimer = (cx, timer) => {
  assert.ok(timer, "expected a queued timer");
  assert.equal(timer.cancelled, false);
  timer.fired = true;
  timer.fn(cx);
  return timer;
};

const fireActive = (cx, ms) => {
  const list = activeTimers(cx, ms);
  return fireTimer(cx, list[list.length - 1]);
};

const waitPass = async (panel, since) => {
  await waitFor(() => panel.habiticaController.sync.finished > since);
  await flush();
  await panel.store.whenSaved();
  return panel.habiticaController.sync.lastSummary;
};

test("auto sync: a local todo and daily edit share one debounced pass and reach Habitica", async () => {
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("auto-local", {
    state: recentState(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  assert.equal(panel.habiticaController.habitica.status, "ready");
  await flush();
  assert.equal(server.calls.length, 0, "no request at startup when the last sync is fresh");
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0);

  panel.input.set_value("自动同步待办");
  panel.input.handlers.submit[0]({}, cx);
  panel.dailyInput.set_value("自动同步每日");
  panel.dailyInput.handlers.submit[0]({}, cx);
  await panel.store.whenSaved();
  assert.equal(panel.state.todos.length, 1);
  assert.equal(panel.state.dailies.length, 1);
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 1, "both edits share one queued pass");
  assert.equal(server.calls.length, 0, "nothing is sent before the debounce fires");

  const since = panel.habiticaController.sync.finished;
  const before = panel.state.habitica.lastSyncAt;
  fireActive(cx, AUTO_DEBOUNCE_MS);
  const summary = await waitPass(panel, since);
  assert.equal(summary.ok, true);
  assert.equal(summary.created, 2);
  assert.equal(server.callsOf("createTasks").length, 2);
  assert.equal(server.tasks.size, 2);
  assert.ok(panel.state.todos[0].habitica?.id);
  assert.ok(panel.state.dailies[0].habitica?.id);
  assert.equal(panel.state.habitica.lastError, null);
  assert.ok(panel.state.habitica.lastSyncAt >= before);
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0, "the pass does not queue itself again");
  await cleanup();
});

test("auto sync: completing and deleting a linked todo trigger passes with the documented rules", async () => {
  const todos = await import("../src/tasks/todos.js");
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("auto-edit", {
    state: recentState({
      todos: [{ id: "t1", text: "写周报", note: "", sub: [], done: false, createdAt: 1, doneAt: null }],
    }),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  // Link the todo with a manual pass; only automatic passes use the cooldown.
  await panel.habiticaController.start(cx);
  await flush();
  await panel.store.whenSaved();
  const remoteId = panel.state.todos[0].habitica?.id;
  assert.ok(remoteId);
  assert.equal(server.tasks.get(remoteId).completed, false);
  server.clearCalls();

  // Completing it locally queues a debounced pass that marks it done remotely.
  todos.toggleTodo(panel, "t1", cx);
  await panel.store.whenSaved();
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 1);
  assert.equal(server.calls.length, 0);
  let since = panel.habiticaController.sync.finished;
  fireActive(cx, AUTO_DEBOUNCE_MS);
  let summary = await waitPass(panel, since);
  assert.equal(summary.ok, true);
  assert.equal(server.tasks.get(remoteId).completed, true);
  assert.equal(panel.state.habitica.lastError, null);

  // Deleting it locally queues the next pass after the cooldown; the remote
  // task stays and the tombstone stops it from being imported back.
  const beforeDeleteCalls = server.calls.length;
  todos.deleteTodo(panel, "t1", cx);
  await panel.store.whenSaved();
  assert.equal(panel.state.todos.length, 0);
  assert.ok(panel.state.habitica.ignored.includes(remoteId));
  const deferred = activeTimers(cx).filter(
    (t) => t.ms > AUTO_DEBOUNCE_MS && t.ms <= AUTO_COOLDOWN_MS && t.ms !== UNDO_TTL_MS,
  );
  const pending = deferred[deferred.length - 1];
  assert.ok(pending, "the next automatic pass waits out the cooldown");
  assert.equal(server.calls.length, beforeDeleteCalls);

  const realNow = Date.now;
  Date.now = () => realNow() + AUTO_COOLDOWN_MS + 1000;
  since = panel.habiticaController.sync.finished;
  try {
    fireTimer(cx, pending);
    summary = await waitPass(panel, since);
  } finally {
    Date.now = realNow;
  }
  assert.equal(summary.ok, true);
  assert.ok(server.calls.length > beforeDeleteCalls);
  assert.equal(panel.state.todos.length, 0, "the tombstone keeps the deleted task from coming back");
  assert.ok(server.tasks.has(remoteId), "a local delete still leaves the remote task alone");
  assert.equal(panel.state.habitica.lastError, null);
  await cleanup();
});

test("auto sync: a stale lastSyncAt catches up at startup and hourly checks are due-aware", async () => {
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const stale = Date.now() - AUTO_PERIOD_MS - 60000;
  const { panel, cx, cleanup } = await bootPanel("auto-day", {
    state: recentState({
      habitica: {
        lastSyncAt: stale,
        lastError: null,
        blockedUntil: 0,
        timezoneOffset: -480,
        ignored: [],
      },
    }),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  assert.equal(panel.habiticaController.habitica.status, "ready");
  await flush();
  assert.equal(server.calls.length, 0, "the overdue pass waits for its timer");
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 1, "the overdue check queued a pass");
  let since = panel.habiticaController.sync.finished;
  fireActive(cx, AUTO_DEBOUNCE_MS);
  let summary = await waitPass(panel, since);
  assert.equal(summary.ok, true);
  assert.ok(panel.state.habitica.lastSyncAt > stale);
  assert.equal(panel.state.habitica.lastError, null);
  assert.ok(server.calls.length > 0);

  // A fresh sync is not repeated by the hourly check.
  const calls = server.calls.length;
  fireActive(cx, AUTO_CHECK_MS);
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0);
  await flush();
  assert.equal(server.calls.length, calls);
  assert.equal(activeTimers(cx, AUTO_CHECK_MS).length, 1, "the hourly check re-armed itself");

  // A day later the next hourly check sees the stale timestamp and syncs.
  const fakeNow = Date.now() + AUTO_PERIOD_MS + 3600000;
  const realNow = Date.now;
  Date.now = () => fakeNow;
  since = panel.habiticaController.sync.finished;
  try {
    panel.state.habitica.lastSyncAt = fakeNow - AUTO_PERIOD_MS - 1000;
    fireActive(cx, AUTO_CHECK_MS);
    assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 1);
    fireActive(cx, AUTO_DEBOUNCE_MS);
    summary = await waitPass(panel, since);
  } finally {
    Date.now = realNow;
  }
  assert.equal(summary.ok, true);
  assert.equal(panel.state.habitica.lastError, null);
  await cleanup();
});

test("auto sync: blocked windows defer, missing credentials skip, and close cancels timers", async () => {
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const blockedUntil = Date.now() + 60000;
  const { panel, cx, cleanup } = await bootPanel("auto-blocked", {
    state: recentState({
      habitica: {
        lastSyncAt: Date.now(),
        lastError: null,
        blockedUntil,
        timezoneOffset: -480,
        ignored: [],
      },
    }),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  panel.input.set_value("限流期间");
  panel.input.handlers.submit[0]({}, cx);
  await panel.store.whenSaved();
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 1);
  fireActive(cx, AUTO_DEBOUNCE_MS);
  assert.equal(server.calls.length, 0, "a blocked window sends nothing");
  const deferred = activeTimers(cx).find((t) => t.ms > 50000 && t.ms <= 61000);
  assert.ok(deferred, "the pass is re-queued for the end of the window");
  await panel.close();
  assert.equal(deferred.cancelled, true, "closing cancels the deferred pass");
  assert.equal(activeTimers(cx, AUTO_CHECK_MS).length, 0, "closing cancels the hourly check");
  await cleanup();

  // Without credentials a local edit never queues a request.
  const second = await bootPanel("auto-nocreds", { state: recentState() });
  second.panel.input.set_value("离线待办");
  second.panel.input.handlers.submit[0]({}, second.cx);
  await second.panel.store.whenSaved();
  assert.equal(second.panel.state.todos.length, 1);
  assert.equal(activeTimers(second.cx, AUTO_DEBOUNCE_MS).length, 0);
  await second.cleanup();
});

test("auto sync: the period can be changed in settings and shortening it re-checks due", async () => {
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const ninetyMinutesAgo = Date.now() - 90 * 60 * 1000;
  const { panel, cx, saved, cleanup } = await bootPanel("auto-period", {
    state: recentState({
      habitica: {
        lastSyncAt: ninetyMinutesAgo,
        lastError: null,
        blockedUntil: 0,
        timezoneOffset: -480,
        ignored: [],
      },
      todos: [{ id: "t1", text: "旧待办", note: "", sub: [], done: false, createdAt: 1, doneAt: null }],
    }),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  assert.equal(panel.habiticaController.habitica.status, "ready");
  await flush();
  assert.equal(server.calls.length, 0, "90 minutes is fresh under the default 24-hour period");
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0);

  click(panel.render(cx), "tf-settings", cx);
  let root = panel.render(cx);
  assert.match(textOf(root), /自动同步周期/);
  assert.match(textOf(root), /每 24 小时更新一次/);
  assert.ok(findById(root, "tf-sync-period-dec"));
  const inc = findById(root, "tf-sync-period-inc");
  assert.ok(inc);
  const active = inc.calls.find(([name]) => name === "active");
  assert.ok(active, "the stepper buttons declare a pressed style");
  const stepStyles = [];
  const probe = {
    opacity(v) { stepStyles.push(["opacity", v]); return probe; },
    bg(v) { stepStyles.push(["bg", v]); return probe; },
    text_color(v) { stepStyles.push(["text_color", v]); return probe; },
  };
  active[1][0](probe);
  assert.ok(stepStyles.some(([name, value]) => name === "opacity" && value === 0.8));
  assert.ok(stepStyles.some(([name, value]) => name === "bg" && value === "color:selected"));

  // The stepper walks 24 → 12 → 6 → 4 → 2 → 1 h; 90 minutes is still fresh under 2 h.
  for (const expected of [12, 6, 4, 2]) {
    click(panel.render(cx), "tf-sync-period-dec", cx);
    assert.equal(panel.state.settings.syncPeriodHours, expected);
  }
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0, "not due under 2 h yet");
  click(panel.render(cx), "tf-sync-period-dec", cx);
  assert.equal(panel.state.settings.syncPeriodHours, 1);
  root = panel.render(cx);
  assert.match(textOf(root), /每 1 小时更新一次/);
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 1, "shortening the period re-checks due and queues a pass");

  let since = panel.habiticaController.sync.finished;
  fireActive(cx, AUTO_DEBOUNCE_MS);
  const summary = await waitPass(panel, since);
  assert.equal(summary.ok, true);
  assert.ok(panel.state.habitica.lastSyncAt > ninetyMinutesAgo);
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0);

  // The lower bound holds, + moves to the next preset, and the change persists.
  click(panel.render(cx), "tf-sync-period-dec", cx);
  assert.equal(panel.state.settings.syncPeriodHours, 1);
  click(panel.render(cx), "tf-sync-period-inc", cx);
  assert.equal(panel.state.settings.syncPeriodHours, 2);
  await panel.store.whenSaved();
  assert.equal((await saved()).settings.syncPeriodHours, 2);
  await cleanup();
});

test("auto sync: an edit made before credentials are ready queues once they become ready", async () => {
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("auto-resume", {
    state: recentState(),
    fetchImpl,
  });
  assert.equal(panel.habiticaController.habitica.status, "missing");
  panel.input.set_value("离线时添加");
  panel.input.handlers.submit[0]({}, cx);
  await panel.store.whenSaved();
  assert.equal(panel.state.todos.length, 1);
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0, "nothing is scheduled while credentials are missing");
  assert.equal(server.calls.length, 0);

  panel.habiticaController.apply({ userId: USER, apiToken: TOKEN });
  assert.equal(panel.habiticaController.habitica.status, "ready");
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 1, "becoming ready queues the offline edit");
  const since = panel.habiticaController.sync.finished;
  fireActive(cx, AUTO_DEBOUNCE_MS);
  const summary = await waitPass(panel, since);
  assert.equal(summary.ok, true);
  assert.equal(server.tasks.size, 1);
  assert.ok(panel.state.todos[0].habitica?.id);
  await cleanup();
});

test("auto sync: a refused spawn backs off by the cooldown instead of retrying every debounce", async () => {
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("auto-spawn-fail", {
    state: recentState(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  await flush();
  panel.input.set_value("生成失败的待办");
  panel.input.handlers.submit[0]({}, cx);
  await panel.store.whenSaved();
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 1);

  const realSpawn = cx.spawn;
  cx.spawn = () => {
    throw new Error("spawn refused");
  };
  fireActive(cx, AUTO_DEBOUNCE_MS);
  await flush();
  assert.equal(server.calls.length, 0, "no request when the host refuses to spawn");
  assert.equal(panel.habiticaController.sync.running, false);
  assert.equal(panel.habiticaController.sync.promise, null);
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0, "the debounce interval is not reused for retries");
  const retry = activeTimers(cx, AUTO_COOLDOWN_MS).at(-1);
  assert.ok(retry, "a retry waits for the cooldown");

  cx.spawn = realSpawn;
  const since = panel.habiticaController.sync.finished;
  const realNow = Date.now;
  Date.now = () => realNow() + AUTO_COOLDOWN_MS + 1000;
  try {
    fireTimer(cx, retry);
    const summary = await waitPass(panel, since);
    assert.equal(summary.ok, true);
  } finally {
    Date.now = realNow;
  }
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0);
  assert.ok(server.calls.length > 0);
  await cleanup();
});

test("auto sync: a transient read failure retries automatically and clears the error", async () => {
  const server = makeServer({ tzOffset: -480 });
  const base = fetchFor(server);
  let failOnce = 1;
  let attempts = 0;
  const fetchImpl = (url, init) => {
    attempts += 1;
    if (failOnce > 0) {
      failOnce -= 1;
      return Promise.reject(new Error("connect failed"));
    }
    return base(url, init);
  };
  const { panel, cx, cleanup } = await bootPanel("auto-retry", {
    state: recentState(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  await flush();
  panel.input.set_value("网络抖动待办");
  panel.input.handlers.submit[0]({}, cx);
  await panel.store.whenSaved();
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 1);

  let since = panel.habiticaController.sync.finished;
  fireActive(cx, AUTO_DEBOUNCE_MS);
  let summary = await waitPass(panel, since);
  assert.equal(summary.ok, false);
  assert.equal(summary.error.kind, "network");
  assert.equal(summary.mutated, false, "the failure happened before any write");
  assert.equal(panel.state.habitica.lastError.kind, "network");
  assert.equal(attempts, 1, "the failed pass stopped at its first request");
  assert.equal(server.calls.length, 0);
  const retry = activeTimers(cx, AUTO_RETRY_DELAYS_MS[0]).at(-1);
  assert.ok(retry, "the transient read failure queued the first backoff");
  assert.equal(activeTimers(cx, AUTO_DEBOUNCE_MS).length, 0);

  const realNow = Date.now;
  Date.now = () => realNow() + AUTO_RETRY_DELAYS_MS[0] + 1000;
  since = panel.habiticaController.sync.finished;
  try {
    fireTimer(cx, retry);
    summary = await waitPass(panel, since);
  } finally {
    Date.now = realNow;
  }
  assert.equal(summary.ok, true);
  assert.equal(summary.mutated, true);
  assert.ok(attempts > 1);
  assert.equal(panel.state.habitica.lastError, null);
  assert.equal(panel.state.todos.length, 1);
  assert.ok(panel.state.todos[0].habitica?.id, "the retried pass created and linked the local todo");
  assert.equal(server.tasks.size, 1);
  assert.equal(activeTimers(cx, AUTO_RETRY_DELAYS_MS[0]).length, 0);
  assert.equal(activeTimers(cx, AUTO_RETRY_DELAYS_MS[1]).length, 0);
  await cleanup();
});
