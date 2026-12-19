// The Habitica controller on its own: account metadata resets on a fresh
// connection or disconnect, disconnect/close transitions are owned here, and a
// refused spawn settles the pass instead of freezing the running flag.
import test from "node:test";
import assert from "node:assert/strict";
import { makeCx, resetMock } from "./helpers.mjs";

const { createHabiticaController } = await import("../src/habitica/habitica-controller.js");

const EMPTY_META = {
  lastSyncAt: 0,
  lastError: null,
  blockedUntil: 0,
  timezoneOffset: null,
  ignored: [],
  rya: null,
};

function makeApp() {
  const app = {
    cx: makeCx(),
    loading: false,
    ui: {
      habitica: {
        connecting: false,
        editingHabitica: false,
        habiticaFocus: null,
        confirmDisconnect: false,
        habiticaFormError: null,
        ryaChecked: {},
      },
    },
    state: {
      habitica: {
        lastSyncAt: 1234,
        lastError: { kind: "network", status: 0, message: "old", at: 1 },
        blockedUntil: 999,
        timezoneOffset: -480,
        ignored: ["old_remote"],
      },
    },
    saveCount: 0,
    save() {
      this.saveCount += 1;
    },
    autoSync: {
      resumed: 0,
      started: 0,
      cancelledRetries: 0,
      lastReason: null,
      finished: [],
      resume() {
        this.resumed += 1;
      },
      cancelRetry() {
        this.cancelledRetries += 1;
      },
      onPassStarted(reason) {
        this.started += 1;
        this.lastReason = reason;
      },
      onPassFinished(summary) {
        this.finished.push(summary);
      },
    },
  };
  return app;
}

test("controller owns account metadata resets and disconnect transitions", () => {
  resetMock("/tmp/tf-controller-home");
  const app = makeApp();
  const ctl = createHabiticaController(app);
  assert.equal(ctl.beginDisconnect(), true);
  assert.equal(ctl.beginDisconnect(), false, "beginDisconnect is idempotent while waiting");
  ctl.endDisconnect();
  assert.equal(ctl.sync.disconnecting, false);

  ctl.sync.lastSummary = { ok: true, done: false, blocked: false, cancelled: false, error: null };
  app.state.habitica.rya = { needed: true, day: "2026-12-17", candidates: [] };
  app.ui.habitica.ryaChecked = { r1: true };
  ctl.apply({ userId: "user_12345678", apiToken: "token_abc" }, { resetMeta: true });
  assert.equal(ctl.habitica.status, "ready");
  assert.equal(ctl.habitica.maskedId, "user…5678");
  assert.ok(ctl.habitica.client);
  assert.equal(app.autoSync.resumed, 1, "becoming ready asks the auto planner to resume");
  assert.deepEqual(app.state.habitica, EMPTY_META);
  assert.deepEqual(app.ui.habitica.ryaChecked, {});
  assert.equal(ctl.sync.lastSummary, null);

  // Loading saved credentials keeps the persisted sync metadata.
  app.state.habitica.lastSyncAt = 555;
  app.state.habitica.ignored = ["remote_1"];
  ctl.apply({ userId: "user_12345678", apiToken: "token_abc" });
  assert.equal(app.state.habitica.lastSyncAt, 555);
  assert.deepEqual(app.state.habitica.ignored, ["remote_1"]);

  // Clearing resets the account metadata, clears the form and saves.
  app.ui.habitica.editingHabitica = true;
  app.state.habitica.rya = { needed: true, day: "2026-12-17", candidates: [] };
  app.ui.habitica.ryaChecked = { r1: true };
  ctl.sync.lastSummary = { ok: true, done: false };
  ctl.clear();
  assert.equal(ctl.habitica.status, "missing");
  assert.equal(app.ui.habitica.editingHabitica, false);
  assert.equal(ctl.sync.lastSummary, null);
  assert.equal(app.autoSync.cancelledRetries, 1, "disconnecting cancels any queued retry");
  assert.deepEqual(app.state.habitica, EMPTY_META);
  assert.deepEqual(app.ui.habitica.ryaChecked, {});
  assert.equal(app.saveCount, 1);
});

test("controller forwards RYA confirm options and clears checked choices after resolution", async () => {
  resetMock("/tmp/tf-controller-rya");
  const app = makeApp();
  const ctl = createHabiticaController(app);
  ctl.apply({ userId: "user_12345678", apiToken: "token_abc" });
  app.state.habitica.rya = { needed: true, day: "2026-12-17", candidates: [{ id: "r1", text: "Read" }] };
  app.ui.habitica.ryaChecked = { r1: true };

  let seen = null;
  const first = ctl.start(
    app.cx,
    async (args) => {
      seen = args;
      return { ok: true, done: true, blocked: false, cancelled: false, requests: 1, blockedUntil: 0, error: null };
    },
    "rya",
    { ryaConfirm: { checked: ["r1"] } },
  );
  assert.ok(first && typeof first.then === "function");
  assert.equal(app.autoSync.lastReason, "rya");
  await first;
  assert.deepEqual(seen.ryaConfirm, { checked: ["r1"] });
  assert.equal(seen.state, app.state);
  assert.deepEqual(app.ui.habitica.ryaChecked, { r1: true }, "checked stays while RYA is pending");

  let normal = null;
  const second = ctl.start(app.cx, async (args) => {
    normal = args;
    app.state.habitica.rya = null;
    return { ok: true, done: true, blocked: false, cancelled: false, requests: 1, blockedUntil: 0, error: null };
  });
  assert.ok(second && typeof second.then === "function");
  await second;
  assert.equal("ryaConfirm" in normal, false);
  assert.deepEqual(app.ui.habitica.ryaChecked, {}, "checked clears once RYA resolves");
  ctl.close();
});

test("controller settles a refused spawn and runs a normal pass once", async () => {
  resetMock("/tmp/tf-controller-home");
  const app = makeApp();
  const ctl = createHabiticaController(app);
  ctl.apply({ userId: "user_12345678", apiToken: "token_abc" });

  ctl.sync.disconnecting = true;
  assert.equal(ctl.start(app.cx, async () => null), null);
  assert.equal(ctl.sync.finished, 0);
  ctl.endDisconnect();

  const realSpawn = app.cx.spawn;
  app.cx.spawn = () => {
    throw new Error("no task");
  };
  const refused = ctl.start(app.cx, async () => ({ ok: true, done: true }));
  assert.equal(refused, null);
  assert.equal(ctl.sync.running, false);
  assert.equal(ctl.sync.promise, null);
  assert.equal(ctl.sync.finished, 1);
  assert.deepEqual(app.autoSync.finished, [null]);
  app.cx.spawn = realSpawn;

  let runs = 0;
  const done = ctl.start(app.cx, async () => {
    runs += 1;
    return { ok: true, done: true, blocked: false, cancelled: false, requests: 1, blockedUntil: 0, error: null };
  });
  assert.ok(done && typeof done.then === "function");
  assert.equal(ctl.sync.running, true);
  assert.equal(app.autoSync.started, 1);
  assert.equal(app.autoSync.lastReason, "manual");
  const waiting = ctl.waitForPass();
  const [summary] = await Promise.all([done, waiting]);
  assert.equal(summary.ok, true);
  assert.equal(runs, 1);
  assert.equal(ctl.sync.running, false);
  assert.equal(ctl.sync.promise, null);
  assert.equal(ctl.sync.finished, 2);
  assert.equal(app.saveCount, 1);

  ctl.close();
  assert.equal(ctl.sync.closed, true);
  assert.equal(ctl.start(app.cx, async () => null), null);
});
