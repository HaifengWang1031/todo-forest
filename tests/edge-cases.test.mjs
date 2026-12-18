// Extra edge cases for the auto-sync timer planner, dial pointer guards and
// toggle rendering. They target branches that the main suites leave open.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { makeCx, resetMock, tempHome } from "./helpers.mjs";
import { AUTO_COOLDOWN_MS, AUTO_DEBOUNCE_MS, createAutoSync } from "../src/habitica/auto-sync.js";
import { dialDown, dialKey, dialMove, dialRawAngle, dialUp, commitMinutes, stepMinutesByKey, setMinutes } from "../src/focus/dial.js";
import { FOCUS_PANEL, LANG_KEY } from "../src/app/shared-keys.js";

test("auto-sync: timer failures, throwing starts and null baselines stay safe", () => {
  let state = { todos: [], dailies: [] };
  const sync = { running: false, disconnecting: false };
  const options = {
    getState: () => state,
    getSync: () => sync,
    isReady: () => true,
    isClosed: () => false,
    now: () => 5000,
  };
  const after = (ms, cb) => {
    const t = { ms, cb, cancelled: false };
    timers.push(t);
    return { cancel() { t.cancelled = true; } };
  };
  const timers = [];

  const fresh = createAutoSync({ ...options, start: () => true, after });
  assert.equal(fresh.noteLocalChange(state), false);
  assert.equal(fresh.resume(), false);

  const freshResume = createAutoSync({ ...options, start: () => true, after });
  assert.equal(freshResume.resume(), false);

  const badPeriod = createAutoSync({
    ...options,
    start: () => true,
    getPeriodMs: () => { throw new Error("bad period"); },
    after,
  });
  assert.equal(badPeriod.refresh(), false);

  const boomTimers = [];
  const boom = createAutoSync({
    ...options,
    start: () => { throw new Error("spawn refused"); },
    after: (ms, cb) => {
      const t = { ms, cb, cancelled: false };
      boomTimers.push(t);
      return { cancel() { t.cancelled = true; } };
    },
  });
  boom.start({});
  state = { todos: [{ id: "t1", text: "A", note: "", done: false, sub: [] }], dailies: [] };
  assert.equal(boom.noteLocalChange(state), true);
  const autoTimer = boomTimers.find((t) => !t.cancelled && t.ms === AUTO_DEBOUNCE_MS);
  assert.ok(autoTimer);
  autoTimer.cb({});
  assert.ok(boomTimers.some((t) => t.ms === AUTO_COOLDOWN_MS && !t.cancelled));

  const noTimer = createAutoSync({
    ...options,
    start: () => true,
    after: () => { throw new Error("no host timer"); },
  });
  noTimer.start({});
  state = { todos: [{ id: "t2", text: "B", note: "", done: false, sub: [] }], dailies: [] };
  assert.equal(noTimer.noteLocalChange(state), true);
});

test("dial: missing geometry, dead zone, drag guards and key boundaries", () => {
  const app = {
    loading: false,
    minutes: 25,
    dialFocus: { focused: 0, focus() { this.focused += 1; } },
    dial: { drag: false, angle: null, lastRaw: null },
    state: { active: null, settings: { lastMinutes: 25 } },
    commits: 0,
    commit() { this.commits += 1; },
  };
  const cx = {
    notifies: 0,
    stopped: 0,
    notify() { this.notifies += 1; },
    stop_propagation() { this.stopped += 1; },
  };
  const box = { width: 100, height: 100 };
  assert.equal(dialRawAngle(null), null);
  assert.equal(dialRawAngle({ local_position: { x: 1, y: 1 } }), null);
  assert.equal(dialRawAngle({ bounds: box }), null);
  assert.equal(dialRawAngle({ bounds: { width: 0, height: 0 }, local_position: { x: 0, y: 0 } }), null);
  assert.equal(dialRawAngle({ bounds: box, local_position: { x: 50, y: 50 } }), null);
  assert.equal(typeof dialRawAngle({ bounds: box, local_position: { x: 93, y: 50 } }), "number");

  app.state.active = { kind: "focus" };
  dialDown(app, { bounds: box, local_position: { x: 93, y: 50 } }, cx);
  assert.equal(app.dialFocus.focused, 1);
  assert.equal(app.dial.drag, false);
  app.state.active = null;

  dialDown(app, { bounds: box, local_position: { x: 50, y: 50 } }, cx);
  assert.equal(app.dial.drag, false);
  dialDown(app, { bounds: box, local_position: { x: 93, y: 50 } }, cx);
  assert.equal(app.dial.drag, true);
  const first = app.minutes;
  const notifies = cx.notifies;
  dialDown(app, { bounds: box, local_position: { x: 93, y: 50 } }, cx);
  assert.equal(app.minutes, first);
  assert.equal(cx.notifies, notifies + 1, "the same minute does not notify again; only dialDown repaints")

  app.dial.drag = false;
  dialMove(app, { pressed_button: "left", bounds: box, local_position: { x: 93, y: 50 } }, cx);
  app.dial.drag = true;
  dialMove(app, { pressed_button: "right" }, cx);
  assert.equal(app.dial.drag, false);
  assert.equal(app.state.settings.lastMinutes, first);

  app.dial.drag = true;
  dialMove(app, { pressed_button: "left", bounds: box, local_position: { x: 50, y: 50 } }, cx);
  dialMove(app, { pressed_button: "left", bounds: box, local_position: { x: 93, y: 40 } }, cx);
  assert.equal(app.dial.drag, true);
  dialUp(app, cx);
  assert.equal(app.dial.drag, false);
  commitMinutes(app, cx);
  assert.equal(app.commits, 2, "dialUp and the right-button move commit; a second commitMinutes is a no-op")

  dialKey(app, { keystroke: "a" }, cx);
  assert.equal(cx.stopped, 0);
  app.loading = true;
  dialKey(app, { keystroke: "left" }, cx);
  assert.equal(cx.stopped, 0);
  app.loading = false;
  app.state.active = { kind: "focus" };
  stepMinutesByKey(app, 1, cx);
  assert.equal(cx.stopped, 0);
  app.state.active = null;
  app.minutes = 5;
  stepMinutesByKey(app, -1, cx);
  app.minutes = 180;
  stepMinutesByKey(app, 1, cx);
  assert.equal(app.minutes, 180);
  app.loading = true;
  dialKey(app, { keystroke: "right" }, cx);
  app.loading = false;
  app.minutes = 25;
  dialKey(app, { key: "right" }, cx);
  assert.equal(app.minutes, 30);
  assert.equal(cx.stopped, 1);

  const noNotify = { notifies: 0, notify() { this.notifies += 1; } };
  setMinutes(app, 30, noNotify);
  assert.equal(noNotify.notifies, 0);
});

test("toggle: findNode guards, shared-language fallback and hidden-panel rendering", async () => {
  const home = await tempHome("tf-toggle-edge-");
  const g = resetMock(home);
  try {
    const mod = await import("../src/app/toggle.js?copy=toggle");
    const Toggle = mod.default;
    assert.equal(mod.findNode(null, "x"), null);
    assert.equal(mod.findNode({ id: "a", children: [null, { id: "b" }] }, "x"), null);
    assert.equal(mod.findNode(g.layout, FOCUS_PANEL).id, FOCUS_PANEL);

    const toggle = new Toggle();
    const cx = makeCx();
    toggle.init(cx);
    g.shared = new Map([[LANG_KEY, "en"]]);
    assert.ok(toggle.render(cx));
    g.shared = new Map([[LANG_KEY, "fr"]]);
    assert.ok(toggle.render(cx));
    g.shared = null;
    assert.ok(toggle.render(cx));
    g.shared = new Map();
    g.layout.children[0].hidden = true;
    assert.ok(toggle.render(cx));
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});
